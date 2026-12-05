import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import { type AuthUser, type Role, ROLES } from '../types';

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  full_name: string;
  role: Role;
  organization: string | null;
  is_active: number;
  created_at: string;
  last_login_at: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  organization: string | null;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

function toPublic(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    organization: row.organization,
    is_active: !!row.is_active,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

function toAuthUser(row: UserRow): AuthUser {
  return { id: row.id, username: row.username, full_name: row.full_name, role: row.role, organization: row.organization };
}

/* ------------------------------------------------------------------ */
/* Password hashing (scrypt, no extra dependency)                      */
/* ------------------------------------------------------------------ */

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/* ------------------------------------------------------------------ */
/* JWT (HS256)                                                         */
/* ------------------------------------------------------------------ */

const b64 = (value: string | Buffer): string => Buffer.from(value).toString('base64url');

function sign(data: string): string {
  return createHmac('sha256', env.jwtSecret).update(data).digest('base64url');
}

export function signToken(user: AuthUser): string {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + env.jwtExpiresHours * 3600;
  const payload = b64(JSON.stringify({ sub: user.id, role: user.role, exp }));
  return `${header}.${payload}.${sign(`${header}.${payload}`)}`;
}

/** Verifies signature + expiry and returns the CURRENT user (so deactivation / role changes apply at once). */
export function authenticateToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = Buffer.from(sign(`${header}.${payload}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    if (!claims.sub || !claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(claims.sub) as UserRow | undefined;
    if (!row || !row.is_active) return null;
    return toAuthUser(row);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Login + user management                                             */
/* ------------------------------------------------------------------ */

export function login(username: string, password: string): { token: string; user: AuthUser } {
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim().toLowerCase()) as
    | UserRow
    | undefined;
  // Always run a hash comparison so response time does not reveal whether the username exists.
  const ok = row ? verifyPassword(password, row.password_hash) : verifyPassword(password, 'scrypt$00$00');
  if (!row || !ok) {
    logActivity(null, 'login_failed', `username "${username.trim().slice(0, 60)}"`);
    throw new HttpError(401, 'Invalid username or password');
  }
  if (!row.is_active) {
    logActivity(toAuthUser(row), 'login_blocked', 'account deactivated');
    throw new HttpError(403, 'This account has been deactivated. Contact the administrator.');
  }
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), row.id);
  const user = toAuthUser(row);
  logActivity(user, 'login', `role ${user.role}`);
  return { token: signToken(user), user };
}

export function listUsers(): PublicUser[] {
  return (db.prepare('SELECT * FROM users ORDER BY role, username').all() as UserRow[]).map(toPublic);
}

export interface NewUser {
  username: string;
  password: string;
  full_name: string;
  role: Role;
  organization: string | null;
}

export function createUser(input: NewUser, actor: AuthUser | null): PublicUser {
  const username = input.username.trim().toLowerCase();
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
    throw new HttpError(409, `Username "${username}" already exists`);
  }
  const row: UserRow = {
    id: randomUUID(),
    username,
    password_hash: hashPassword(input.password),
    full_name: input.full_name.trim(),
    role: input.role,
    organization: input.organization,
    is_active: 1,
    created_at: nowIso(),
    last_login_at: null,
  };
  db.prepare(
    `INSERT INTO users (id, username, password_hash, full_name, role, organization, is_active, created_at, last_login_at)
     VALUES (@id, @username, @password_hash, @full_name, @role, @organization, @is_active, @created_at, @last_login_at)`,
  ).run(row);
  logActivity(actor, 'user_created', `${username} (${input.role})`);
  return toPublic(row);
}

export interface UserPatch {
  full_name?: string;
  role?: Role;
  organization?: string | null;
  is_active?: boolean;
  password?: string;
}

export function updateUser(id: string, patch: UserPatch, actor: AuthUser): PublicUser {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!row) throw new HttpError(404, `User "${id}" not found`);
  if (id === actor.id) {
    if (patch.is_active === false) throw new HttpError(409, 'You cannot deactivate your own account');
    if (patch.role !== undefined && patch.role !== row.role) throw new HttpError(409, 'You cannot change your own role');
  }
  if (patch.role !== undefined && !ROLES.includes(patch.role)) throw new HttpError(400, 'Unknown role');

  const next = {
    id,
    full_name: patch.full_name?.trim() || row.full_name,
    role: patch.role ?? row.role,
    organization: patch.organization === undefined ? row.organization : patch.organization,
    is_active: patch.is_active === undefined ? row.is_active : patch.is_active ? 1 : 0,
    password_hash: patch.password ? hashPassword(patch.password) : row.password_hash,
  };
  db.prepare(
    `UPDATE users SET full_name = @full_name, role = @role, organization = @organization,
                      is_active = @is_active, password_hash = @password_hash WHERE id = @id`,
  ).run(next);

  const changes = [
    patch.role !== undefined && patch.role !== row.role ? `role ${row.role} -> ${patch.role}` : null,
    patch.is_active !== undefined && patch.is_active !== !!row.is_active
      ? patch.is_active
        ? 'activated'
        : 'deactivated'
      : null,
    patch.password ? 'password reset' : null,
  ].filter(Boolean);
  logActivity(actor, 'user_updated', `${row.username}${changes.length ? `: ${changes.join(', ')}` : ''}`);
  return toPublic(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow);
}

/** Names of active organisations for a role (used for the "receiving hospital" and "ambulance ID" pickers). */
export function listOrganizations(role: Role): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT organization FROM users
       WHERE role = ? AND is_active = 1 AND organization IS NOT NULL AND organization <> ''
       ORDER BY organization`,
    )
    .all(role) as Array<{ organization: string }>;
  return rows.map((r) => r.organization);
}

/* ------------------------------------------------------------------ */
/* Activity log                                                        */
/* ------------------------------------------------------------------ */

export function logActivity(user: Pick<AuthUser, 'id' | 'username'> | null, action: string, detail?: string): void {
  try {
    db.prepare('INSERT INTO activity_log (ts, user_id, username, action, detail) VALUES (?, ?, ?, ?, ?)').run(
      nowIso(),
      user?.id ?? null,
      user?.username ?? null,
      action,
      detail ?? null,
    );
  } catch (err) {
    logger.warn(`Could not write activity log: ${(err as Error).message}`);
  }
}

export interface ActivityEntry {
  id: number;
  ts: string;
  user_id: string | null;
  username: string | null;
  action: string;
  detail: string | null;
}

export function listActivity(limit: number): ActivityEntry[] {
  return db.prepare('SELECT * FROM activity_log ORDER BY id DESC LIMIT ?').all(limit) as ActivityEntry[];
}

/* ------------------------------------------------------------------ */
/* Demo accounts                                                       */
/* ------------------------------------------------------------------ */

export const DEMO_ACCOUNTS: Array<NewUser> = [
  { username: 'clinic1', password: 'clinic123', full_name: 'Demo Clinic Staff', role: 'clinic', organization: 'Rampur Primary Health Centre' },
  { username: 'ambulance1', password: 'ambulance123', full_name: 'Demo Ambulance Crew', role: 'ambulance', organization: 'AMB-01' },
  { username: 'hospital1', password: 'hospital123', full_name: 'Demo Hospital Staff', role: 'hospital', organization: 'District Hospital' },
  { username: 'admin1', password: 'admin123', full_name: 'Demo Administrator', role: 'admin', organization: 'RuralCare' },
  { username: 'doctor1', password: 'doctor123', full_name: 'Demo Doctor', role: 'doctor', organization: 'District Hospital' },
];

/** Creates the demo accounts once, only when there are no users at all. */
export function seedDemoUsers(): void {
  if (!env.seedDemoUsers) return;
  const count = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const exists = (username: string) => !!db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
  // Existing demo databases get newly added demo accounts; databases with only real accounts are left alone.
  if (count > 0 && !exists('hospital1')) return;
  const missing = DEMO_ACCOUNTS.filter((a) => !exists(a.username));
  if (missing.length === 0) return;
  for (const account of missing) createUser(account, null);
  logger.warn('Demo accounts created (clinic1 / ambulance1 / hospital1 / admin1). Change these passwords or set SEED_DEMO_USERS=false for real use.');
}
