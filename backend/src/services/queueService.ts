import { randomUUID } from 'crypto';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import type { QueuePriority, QueueStatus, QueueToken } from '../types';
import { hub } from '../websocket/hub';
import { findPatient } from './patientService';

export interface NewToken {
  token_number: number | null;
  patient_id: string | null;
  patient_name: string | null;
  priority: QueuePriority;
}

function getToken(id: string): QueueToken | undefined {
  return db.prepare('SELECT * FROM queue WHERE id = ?').get(id) as QueueToken | undefined;
}

export function requireToken(id: string): QueueToken {
  const token = getToken(id);
  if (!token) throw new HttpError(404, `Queue token "${id}" not found`);
  return token;
}

export function nextTokenNumber(): number {
  const row = db.prepare('SELECT COALESCE(MAX(token_number), 0) AS n FROM queue').get() as { n: number };
  return row.n + 1;
}

/** Waiting + attending tokens; priority tokens first, then first come first served. */
export function listActive(): QueueToken[] {
  return db
    .prepare(
      `SELECT * FROM queue WHERE status IN ('waiting','attending')
       ORDER BY priority DESC, created_at ASC`,
    )
    .all() as QueueToken[];
}

/** Every token created today (any status), oldest first - for the full queue table and statistics. */
export function listToday(): QueueToken[] {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  return db
    .prepare(`SELECT * FROM queue WHERE created_at >= ? ORDER BY token_number ASC`)
    .all(startOfDay.toISOString()) as QueueToken[];
}

export function createToken(input: NewToken): QueueToken {
  let patientId: string | null = null;
  let name = input.patient_name;
  if (input.patient_id) {
    const patient = findPatient(input.patient_id);
    if (!patient) throw new HttpError(404, `Patient "${input.patient_id}" not found`);
    patientId = patient.id;
    name = name ?? patient.name;
  }
  if (!name) throw new HttpError(400, 'patient_name is required when no patient is linked');

  const number = input.token_number ?? nextTokenNumber();
  if (input.token_number !== null && db.prepare('SELECT 1 FROM queue WHERE token_number = ?').get(number)) {
    throw new HttpError(409, `token_number ${number} already exists`);
  }

  const token: QueueToken = {
    id: randomUUID(),
    token_number: number,
    patient_id: patientId,
    patient_name: name,
    status: 'waiting',
    priority: input.priority,
    called_at: null,
    completed_at: null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO queue (id, token_number, patient_id, patient_name, status, priority, called_at, completed_at, created_at)
     VALUES (@id, @token_number, @patient_id, @patient_name, @status, @priority, @called_at, @completed_at, @created_at)`,
  ).run(token);
  hub.broadcast('queue_update', { action: 'created', token });
  return token;
}

function applyStatus(id: string, status: QueueStatus): QueueToken {
  requireToken(id);
  const now = nowIso();
  db.prepare(
    `UPDATE queue SET
       status       = @status,
       called_at    = CASE WHEN @status = 'attending' THEN COALESCE(called_at, @now)
                           WHEN @status = 'waiting' THEN NULL ELSE called_at END,
       completed_at = CASE WHEN @status = 'completed' THEN @now ELSE NULL END
     WHERE id = @id`,
  ).run({ id, status, now });
  return requireToken(id);
}

export function updateStatus(id: string, status: QueueStatus): QueueToken {
  const token = applyStatus(id, status);
  hub.broadcast('queue_update', { action: status === 'cancelled' ? 'cancelled' : 'status_changed', token });
  return token;
}

export function setPriority(id: string, priority: QueuePriority): QueueToken {
  requireToken(id);
  db.prepare('UPDATE queue SET priority = ? WHERE id = ?').run(priority, id);
  const token = requireToken(id);
  hub.broadcast('queue_update', { action: 'priority_changed', token });
  return token;
}

export function patchToken(id: string, patch: { status?: QueueStatus; priority?: QueuePriority }): QueueToken {
  requireToken(id);
  if (patch.priority !== undefined) db.prepare('UPDATE queue SET priority = ? WHERE id = ?').run(patch.priority, id);
  if (patch.status !== undefined) applyStatus(id, patch.status);
  const token = requireToken(id);
  hub.broadcast('queue_update', { action: patch.status === 'cancelled' ? 'cancelled' : 'updated', token });
  return token;
}

export interface CallNextResult {
  called: QueueToken | null;
  completed: QueueToken[];
}

/** Calls the next waiting patient (staff decides who is "priority"; nothing is auto-triaged). */
export function callNext(completeCurrent: boolean): CallNextResult {
  const result = db.transaction((): CallNextResult => {
    const done: QueueToken[] = [];
    if (completeCurrent) {
      const current = db.prepare(`SELECT id FROM queue WHERE status = 'attending'`).all() as { id: string }[];
      for (const { id } of current) done.push(applyStatus(id, 'completed'));
    }
    const next = db
      .prepare(`SELECT id FROM queue WHERE status = 'waiting' ORDER BY priority DESC, created_at ASC LIMIT 1`)
      .get() as { id: string } | undefined;
    return { called: next ? applyStatus(next.id, 'attending') : null, completed: done };
  })();

  for (const token of result.completed) hub.broadcast('queue_update', { action: 'completed', token });
  if (result.called) hub.broadcast('queue_update', { action: 'called', token: result.called });
  return result;
}

export function stats(): {
  waiting: number;
  attending: number;
  completed_today: number;
  cancelled_today: number;
  total_today: number;
} {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const since = startOfDay.toISOString();
  const count = (sql: string, ...params: unknown[]) =>
    (db.prepare(sql).get(...params) as { c: number }).c;
  return {
    waiting: count(`SELECT COUNT(*) AS c FROM queue WHERE status = 'waiting'`),
    attending: count(`SELECT COUNT(*) AS c FROM queue WHERE status = 'attending'`),
    completed_today: count(`SELECT COUNT(*) AS c FROM queue WHERE status = 'completed' AND created_at >= ?`, since),
    cancelled_today: count(`SELECT COUNT(*) AS c FROM queue WHERE status = 'cancelled' AND created_at >= ?`, since),
    total_today: count(`SELECT COUNT(*) AS c FROM queue WHERE created_at >= ?`, since),
  };
}
