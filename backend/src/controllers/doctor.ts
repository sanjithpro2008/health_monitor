import { randomUUID } from 'crypto';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import { canAccessPatient } from '../services/accessService';
import { logActivity } from '../services/authService';
import { listReferrals, requireReferral } from '../services/careService';
import { listPatients, requirePatient } from '../services/patientService';
import { requireToken, updateStatus } from '../services/queueService';
import type { AuthUser, Patient } from '../types';
import { hub } from '../websocket/hub';

export const REFERRAL_VALID_DAYS = 7;

/** Blocks a doctor from patients they are not authorized for. */
export const patientGuard: RequestHandler = (req, _res, next) => {
  next(canAccessPatient(req.user!, req.params.id) ? undefined : new HttpError(403, 'You are not authorized for this patient'));
};

/** Doctors may only mark tokens Consulting/Completed, and "call next" never closes another doctor's consultation. */
export const doctorQueueGuard: RequestHandler = (req, _res, next) => {
  if (req.user!.role === 'doctor') {
    const body = req.body as { status?: string; complete_current?: boolean };
    if (body.status && body.status !== 'attending' && body.status !== 'completed') {
      return next(new HttpError(403, 'Doctors can set Consulting or Completed only'));
    }
    if (body.complete_current !== undefined) body.complete_current = false;
  }
  next();
};

const myPatients = (user: AuthUser): Patient[] => listPatients(undefined, 100000).filter((p) => canAccessPatient(user, p.id));

function describe(user: AuthUser) {
  const has = (sql: string, ...args: string[]) => !!db.prepare(sql).get(...args);
  return myPatients(user).map((p) => ({
    ...p,
    assigned: has('SELECT 1 AS x FROM doctor_assignments WHERE patient_id = ? AND doctor_id = ?', p.id, user.id),
    waiting: has(`SELECT 1 AS x FROM queue WHERE patient_id = ? AND status = 'waiting'`, p.id),
    urgent:
      has(`SELECT 1 AS x FROM alerts WHERE patient_id = ? AND status <> 'resolved'`, p.id) ||
      has(`SELECT 1 AS x FROM referrals WHERE patient_id = ? AND urgency <> 'routine' AND status IN ('sent','received')`, p.id),
  }));
}

export const doctorPatients: RequestHandler = (req, res) => {
  res.json(describe(req.user!));
};

export const doctorOverview: RequestHandler = (req, res) => {
  const rows = describe(req.user!);
  const done = db
    .prepare(`SELECT COUNT(*) AS c FROM consultations WHERE doctor_id = ? AND status = 'completed'`)
    .get(req.user!.id) as { c: number };
  res.json({
    assigned: rows.filter((r) => r.assigned).length,
    waiting: rows.filter((r) => r.waiting).length,
    urgent: rows.filter((r) => r.urgent).length,
    completed_consultations: done.c,
  });
};

/* ---------------- assignment (hospital staff / admin) ---------------- */

export const doctorsList: RequestHandler = (req, res) => {
  const user = req.user!;
  const rows = db
    .prepare(`SELECT id, full_name, organization FROM users WHERE role = 'doctor' AND is_active = 1`)
    .all() as Array<{ organization: string | null }>;
  res.json(user.role === 'admin' ? rows : rows.filter((r) => r.organization === user.organization));
};

export const assignmentSchema = z.object({ patient_id: z.string().min(1), doctor_id: z.string().min(1) });

function requireDoctor(user: AuthUser, doctorId: string): { id: string; organization: string | null } {
  const doctor = db.prepare(`SELECT id, organization FROM users WHERE id = ? AND role = 'doctor' AND is_active = 1`).get(doctorId) as
    | { id: string; organization: string | null }
    | undefined;
  if (!doctor || (user.role !== 'admin' && doctor.organization !== user.organization)) throw new HttpError(404, 'Doctor not found');
  return doctor;
}

export const assignmentCreate: RequestHandler = (req, res) => {
  const body = req.body as z.infer<typeof assignmentSchema>;
  const doctor = requireDoctor(req.user!, body.doctor_id);
  const patient = requirePatient(body.patient_id);
  db.prepare('INSERT OR IGNORE INTO doctor_assignments (patient_id, doctor_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)').run(
    patient.id,
    doctor.id,
    req.user!.id,
    nowIso(),
  );
  hub.broadcast('notification', {
    id: randomUUID(),
    ts: nowIso(),
    kind: 'patient_assigned',
    title: 'Patient assigned',
    message: `${patient.name} (${patient.patient_code})`,
    audience: ['doctor'],
    organization: doctor.organization,
    user_id: doctor.id,
    transfer_id: null,
  });
  logActivity(req.user!, 'doctor_assigned', patient.patient_code);
  res.status(201).json({ patient_id: patient.id, doctor_id: doctor.id });
};

export const assignmentDelete: RequestHandler = (req, res) => {
  const doctor = requireDoctor(req.user!, req.params.doctorId);
  const patient = requirePatient(req.params.patientId);
  db.prepare('DELETE FROM doctor_assignments WHERE patient_id = ? AND doctor_id = ?').run(patient.id, doctor.id);
  logActivity(req.user!, 'doctor_unassigned', patient.patient_code);
  res.json({ removed: true });
};

/* --------------------------- consultations --------------------------- */

const note = z.string().trim().max(4000).nullable().default(null);
export const consultationSchema = z.object({
  patient_id: z.string().min(1),
  queue_token_id: z.string().nullable().default(null),
  symptoms: note,
  observations: note,
  diagnosis: note,
  treatment: note,
  status: z.enum(['consulting', 'completed']).default('consulting'),
});

interface Consultation extends z.infer<typeof consultationSchema> {
  id: string;
  doctor_id: string;
  created_at: string;
  updated_at: string;
}

export const consultationsList: RequestHandler = (req, res) => {
  const patient = requirePatient(req.params.id);
  res.json(db.prepare('SELECT * FROM consultations WHERE patient_id = ? ORDER BY created_at DESC').all(patient.id));
};

function syncToken(tokenId: string | null, status: Consultation['status']): void {
  if (tokenId) updateStatus(tokenId, status === 'completed' ? 'completed' : 'attending');
}

export const consultationCreate: RequestHandler = (req, res) => {
  const body = req.body as z.infer<typeof consultationSchema>;
  const patient = requirePatient(body.patient_id);
  if (!canAccessPatient(req.user!, patient.id)) throw new HttpError(403, 'You are not authorized for this patient');
  if (body.queue_token_id && requireToken(body.queue_token_id).patient_id !== patient.id) {
    throw new HttpError(409, 'That queue token belongs to another patient');
  }
  const now = nowIso();
  const row: Consultation = { ...body, patient_id: patient.id, id: randomUUID(), doctor_id: req.user!.id, created_at: now, updated_at: now };
  db.prepare(
    `INSERT INTO consultations (id, patient_id, doctor_id, queue_token_id, symptoms, observations, diagnosis, treatment, status, created_at, updated_at)
     VALUES (@id, @patient_id, @doctor_id, @queue_token_id, @symptoms, @observations, @diagnosis, @treatment, @status, @created_at, @updated_at)`,
  ).run(row);
  syncToken(row.queue_token_id, row.status);
  logActivity(req.user!, 'consultation_saved', patient.patient_code);
  res.status(201).json(row);
};

export const consultationPatchSchema = consultationSchema.omit({ patient_id: true, queue_token_id: true });

export const consultationUpdate: RequestHandler = (req, res) => {
  const current = db.prepare('SELECT * FROM consultations WHERE id = ?').get(req.params.id) as Consultation | undefined;
  if (!current || current.doctor_id !== req.user!.id) throw new HttpError(404, 'Consultation not found');
  if (!canAccessPatient(req.user!, current.patient_id)) throw new HttpError(403, 'You are not authorized for this patient');
  const b = req.body as z.infer<typeof consultationPatchSchema>;
  db.prepare(
    'UPDATE consultations SET symptoms = ?, observations = ?, diagnosis = ?, treatment = ?, status = ?, updated_at = ? WHERE id = ?',
  ).run(b.symptoms, b.observations, b.diagnosis, b.treatment, b.status, nowIso(), current.id);
  syncToken(current.queue_token_id, b.status);
  logActivity(req.user!, 'consultation_updated', current.id);
  res.json(db.prepare('SELECT * FROM consultations WHERE id = ?').get(current.id));
};

/* --------------------------- referral lookup --------------------------- */

export const patientReferrals: RequestHandler = (req, res) => {
  const patient = requirePatient(req.params.id);
  res.json(listReferrals(req.user!).filter((r) => r.patient_id === patient.id));
};

export const verifySchema = z.object({ code: z.string().trim().min(1).max(64) });

/** Called after scanning a QR code. 404 = invalid (or not yours), 410 = expired. */
export const referralVerify: RequestHandler = (req, res) => {
  const referral = requireReferral((req.body as { code: string }).code, req.user!);
  const age = Date.now() - Date.parse(referral.created_at);
  if (referral.status === 'cancelled' || referral.status === 'completed' || age > REFERRAL_VALID_DAYS * 86_400_000) {
    throw new HttpError(410, 'This referral code has expired');
  }
  logActivity(req.user!, 'referral_verified', referral.referral_code);
  res.json({ referral, patient: requirePatient(referral.patient_id) });
};
