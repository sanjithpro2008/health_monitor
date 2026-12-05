import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import { requireTransfer } from '../services/ambulanceService';
import { logActivity } from '../services/authService';
import { canAccessPatient } from '../services/accessService';
import { findPatient } from '../services/patientService';
import type { AuthUser } from '../types';
import * as care from '../services/careService';
import { ingestTelemetry } from '../services/telemetryService';
import { telemetrySchema } from '../types/schemas';
import { hub } from '../websocket/hub';

export const referralCreateSchema = z.object({
  patient_id: z.string().trim().min(1),
  to_hospital: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(1).max(2000),
  urgency: z.enum(['routine', 'urgent', 'emergency']).default('routine'),
});

export const referralStatusSchema = z.object({ status: z.enum(['received', 'completed', 'cancelled']) });

export const assignmentSchema = z
  .object({
    ambulance_id: z.string().trim().min(1).max(40).optional(),
    eta_minutes: z.number().int().min(0).max(1440).optional(),
  })
  .refine((a) => a.ambulance_id !== undefined || a.eta_minutes !== undefined, { message: 'ambulance_id or eta_minutes is required' });

const batchReading = telemetrySchema
  .omit({ deviceId: true, sentAtMs: true })
  .extend({ clientReadingId: z.string().min(1).max(64), patientId: z.string().min(1).max(64) });

export const batchSchema = z.object({
  deviceId: z.string().trim().min(1).max(64),
  sentAtMs: z.number().int().nonnegative().optional(),
  readings: z.array(batchReading).min(1).max(200),
});

const withPatient = (a: care.Alert) => {
  const p = findPatient(a.patient_id);
  return { ...a, patient: p ? { name: p.name, patient_code: p.patient_code } : null };
};

function requireAlert(id: string, user: AuthUser): care.Alert {
  const alert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(id) as care.Alert | undefined;
  if (!alert || !canAccessPatient(user, alert.patient_id)) throw new HttpError(404, `Alert "${id}" not found`);
  return alert;
}

export const alertsList = (req: Request, res: Response): void => {
  const { status, patient_id } = req.query;
  const wanted = typeof patient_id === 'string' ? (findPatient(patient_id)?.id ?? '') : null;
  res.json(
    care
      .listAlerts(typeof status === 'string' ? status : undefined)
      .filter((a) => (wanted === null || a.patient_id === wanted) && canAccessPatient(req.user!, a.patient_id))
      .map(withPatient),
  );
};
export const alertGet = (req: Request, res: Response): void => {
  res.json(withPatient(requireAlert(req.params.id, req.user!)));
};
export const alertAcknowledge = (req: Request, res: Response): void => {
  requireAlert(req.params.id, req.user!);
  res.json(withPatient(care.updateAlert(req.params.id, 'acknowledged', req.user!)));
};
export const alertResolve = (req: Request, res: Response): void => {
  requireAlert(req.params.id, req.user!);
  res.json(withPatient(care.updateAlert(req.params.id, 'resolved', req.user!)));
};

export const referralCreate = (req: Request, res: Response): void => {
  res.status(201).json(care.createReferral(req.body as care.NewReferral, req.user!));
};
export const referralList = (req: Request, res: Response): void => {
  res.json(care.listReferrals(req.user!));
};
export const referralGet = (req: Request, res: Response): void => {
  const referral = care.requireReferral(req.params.id, req.user!);
  logActivity(req.user!, 'referral_viewed', referral.referral_code);
  res.json(referral);
};
export const referralSetStatus = (req: Request, res: Response): void => {
  const { status } = req.body as { status: care.ReferralStatus };
  if (req.user!.role === 'doctor' && status === 'cancelled') throw new HttpError(403, 'Doctors cannot cancel referrals');
  res.json(care.setReferralStatus(req.params.id, status, req.user!));
};
export const referralIssueToken = (req: Request, res: Response): void => {
  const result = care.referralToken(req.params.id, req.user!);
  res.status(result.created ? 201 : 200).json(result);
};

/** PNG QR code that holds only the referral code, never medical data. Needs the "qrcode" package. */
export async function referralQr(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const referral = care.requireReferral(req.params.id, req.user!);
    let qr: { toDataURL(text: string): Promise<string> };
    try {
      qr = require('qrcode');
    } catch {
      throw new HttpError(501, 'QR support is not installed. Run: npm install');
    }
    res.json({ referral_code: referral.referral_code, qr_data_url: await qr.toDataURL(referral.referral_code) });
  } catch (err) {
    next(err);
  }
}

/** Assign / re-assign an ambulance or update the ETA. Crews may change the ETA only. */
export const transferAssignment = (req: Request, res: Response): void => {
  const user = req.user!;
  const body = req.body as z.infer<typeof assignmentSchema>;
  const current = requireTransfer(req.params.id, user);
  if (body.ambulance_id !== undefined && user.role === 'ambulance') throw new HttpError(403, 'Ambulance crews cannot reassign transfers');
  if (current.transfer_status === 'completed') throw new HttpError(409, 'Transfer is already completed');
  db.prepare('UPDATE incoming_ambulance SET ambulance_id = ?, eta_minutes = ?, updated_at = ? WHERE id = ?').run(
    body.ambulance_id ?? current.ambulance_id,
    body.eta_minutes ?? current.eta_minutes,
    nowIso(),
    current.id,
  );
  const transfer = requireTransfer(current.id);
  hub.broadcast('ambulance_patient', transfer);
  hub.broadcast('notification', {
    id: `${transfer.id}-${Date.now()}`,
    ts: nowIso(),
    kind: 'transfer_eta',
    title: 'Ambulance update',
    message: `${transfer.patient_name}: ${transfer.ambulance_id ?? 'unassigned'}, ETA ${transfer.eta_minutes ?? '?'} min`,
    audience: ['hospital'],
    organization: transfer.receiving_hospital,
    transfer_id: transfer.transfer_id,
  });
  logActivity(user, 'transfer_assignment', `${transfer.transfer_id} ${transfer.ambulance_id ?? '-'} ETA ${transfer.eta_minutes ?? '-'}`);
  res.json(transfer);
};

/** Offline sync: oldest first; repeated clientReadingId values are ignored. */
export const telemetryBatch = (req: Request, res: Response): void => {
  const { deviceId, sentAtMs, readings } = req.body as z.infer<typeof batchSchema>;
  // Without a time of capture an old reading would be stamped "now", so reject the whole batch.
  const undated = readings.some((r) => !r.timestamp && (r.capturedAtMs === undefined || sentAtMs === undefined));
  if (undated) throw new HttpError(400, 'each reading needs timestamp, or capturedAtMs with sentAtMs on the batch');
  const results = readings.map((r) => ({
    clientReadingId: r.clientReadingId,
    ...ingestTelemetry({ ...r, deviceId, sentAtMs }, { backfill: true }),
  }));
  res.json({
    received: results.length,
    stored: results.filter((r) => r.stored).length,
    duplicates: results.filter((r) => r.duplicate).length,
    results,
  });
};
