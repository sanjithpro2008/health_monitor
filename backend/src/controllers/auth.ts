import type { Request, Response } from 'express';
import { db } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import { listTransfers } from '../services/ambulanceService';
import {
  createUser,
  listActivity,
  listOrganizations,
  listUsers,
  login,
  type NewUser,
  updateUser,
  type UserPatch,
} from '../services/authService';
import { listDevices } from '../services/deviceService';
import { hub } from '../websocket/hub';

/* ------------------------------ auth ----------------------------- */

export const authLogin = (req: Request, res: Response): void => {
  const { username, password } = req.body as { username: string; password: string };
  res.json(login(username, password));
};

export const authMe = (req: Request, res: Response): void => {
  res.json({ user: req.user });
};

/** Names used by the transfer form: receiving hospitals, ambulance units and clinics that have an active account. */
export const lookups = (_req: Request, res: Response): void => {
  res.json({
    hospitals: listOrganizations('hospital'),
    ambulances: listOrganizations('ambulance'),
    clinics: listOrganizations('clinic'),
  });
};

/* ------------------------------ admin ---------------------------- */

export const adminUsers = (_req: Request, res: Response): void => {
  res.json(listUsers());
};

export const adminCreateUser = (req: Request, res: Response): void => {
  res.status(201).json(createUser(req.body as NewUser, req.user ?? null));
};

export const adminUpdateUser = (req: Request, res: Response): void => {
  if (!req.user) throw new HttpError(401, 'Authentication required');
  const patch = { ...(req.body as UserPatch) };
  if (typeof patch.organization === 'string' && patch.organization === '') patch.organization = null;
  res.json(updateUser(req.params.id, patch, req.user));
};

export const adminLogs = (req: Request, res: Response): void => {
  const n = Number(req.query.limit);
  const limit = Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 500) : 100;
  res.json(listActivity(limit));
};

export const adminOverview = (_req: Request, res: Response): void => {
  const count = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const devices = listDevices();
  const transfers = listTransfers();
  res.json({
    clinics: count(`SELECT COUNT(DISTINCT organization) AS c FROM users WHERE role = 'clinic' AND organization IS NOT NULL AND organization <> ''`),
    hospitals: count(`SELECT COUNT(DISTINCT organization) AS c FROM users WHERE role = 'hospital' AND organization IS NOT NULL AND organization <> ''`),
    ambulance_accounts: count(`SELECT COUNT(*) AS c FROM users WHERE role = 'ambulance'`),
    users_total: count('SELECT COUNT(*) AS c FROM users'),
    users_active: count('SELECT COUNT(*) AS c FROM users WHERE is_active = 1'),
    patients: count('SELECT COUNT(*) AS c FROM patients'),
    devices_registered: devices.length,
    devices_active: devices.filter((d) => d.is_connected).length,
    transfers_total: transfers.length,
    transfers_active: transfers.filter((t) => t.transfer_status !== 'completed').length,
    websocket_clients: hub.clientCount(),
  });
};
