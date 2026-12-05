import { randomUUID } from 'crypto';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import type { AuthUser, Role } from '../types';
import { hub } from '../websocket/hub';
import { logActivity } from './authService';
import { listForPatient } from './measurementService';
import { requirePatient } from './patientService';
import { createToken, requireToken } from './queueService';

/* Emergency alerts, digital referrals and offline-sync de-duplication. */

function notify(kind: string, title: string, message: string, audience: Role[], organization: string | null, patientId?: string): void {
  hub.broadcast('notification', { id: randomUUID(), ts: nowIso(), kind, title, message, audience, organization, patient_id: patientId, transfer_id: null });
}

/* ------------------------------ alerts ------------------------------ */

/** DEMO PLACEHOLDERS, not clinical guidance. A clinician must confirm them. */
export const THRESHOLDS = {
  heart_rate: { low: 50, high: 120, unit: 'bpm' },
  spo2: { low: 92, high: null, unit: '%' },
  temperature: { low: null, high: 38, unit: 'C' },
} as const;

export type Metric = keyof typeof THRESHOLDS;

/** Also demo placeholders. */
function severityOf(metric: Metric, value: number): 'warning' | 'critical' {
  const critical =
    metric === 'heart_rate' ? value < 40 || value > 140 : metric === 'spo2' ? value < 88 : value > 39.5;
  return critical ? 'critical' : 'warning';
}

export interface Alert {
  id: string;
  patient_id: string;
  device_id: string | null;
  metric: Metric;
  value: number;
  kind: 'low' | 'high';
  message: string;
  severity: 'warning' | 'critical';
  status: 'open' | 'acknowledged' | 'resolved';
  simulated: number;
  recorded_at: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

export interface VitalValues {
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
}

/** Values must already be validated: null means "not measured" and never raises an alert. */
export function evaluateAlerts(
  patientId: string,
  values: VitalValues,
  meta: { device_id: string | null; simulated: boolean; recorded_at?: string },
): Alert[] {
  const created: Alert[] = [];
  for (const metric of Object.keys(THRESHOLDS) as Metric[]) {
    const value = values[metric];
    if (value === null) continue;
    const { low, high, unit } = THRESHOLDS[metric];
    const kind = low !== null && value < low ? 'low' : high !== null && value > high ? 'high' : null;
    if (!kind) continue;
    // One unresolved alert per patient + metric + direction, so a 1 Hz sensor does not flood staff.
    const existing = db
      .prepare(`SELECT * FROM alerts WHERE patient_id = ? AND metric = ? AND kind = ? AND simulated = ? AND status <> 'resolved'`)
      .get(patientId, metric, kind, meta.simulated ? 1 : 0) as Alert | undefined;
    const severity = severityOf(metric, value);
    if (existing) {
      // A warning that worsens to critical is re-opened and announced again.
      if (existing.severity === 'warning' && severity === 'critical') {
        const message = `${meta.simulated ? '[SIMULATED] ' : ''}${metric.replace('_', ' ')} ${kind}: ${value} ${unit}`;
        db.prepare(`UPDATE alerts SET severity = 'critical', status = 'open', value = ?, message = ?, updated_at = ? WHERE id = ?`).run(value, message, nowIso(), existing.id);
        hub.broadcast('alert_updated', db.prepare('SELECT * FROM alerts WHERE id = ?').get(existing.id));
        notify('emergency_alert', 'Vital sign alert (critical)', message, ['clinic', 'admin', 'doctor'], null, patientId);
      }
      continue;
    }
    const now = nowIso();
    const label = metric.replace('_', ' ');
    const alert: Alert = {
      id: randomUUID(),
      patient_id: patientId,
      device_id: meta.device_id,
      metric,
      value,
      kind,
      message: `${meta.simulated ? '[SIMULATED] ' : ''}${label} ${kind}: ${value} ${unit}`,
      status: 'open',
      severity,
      simulated: meta.simulated ? 1 : 0,
      recorded_at: meta.recorded_at ?? now,
      created_at: now,
      updated_at: now,
      updated_by: null,
    };
    db.prepare(
      `INSERT INTO alerts (id, patient_id, device_id, metric, value, kind, message, severity, status, simulated, recorded_at, created_at, updated_at, updated_by)
       VALUES (@id, @patient_id, @device_id, @metric, @value, @kind, @message, @severity, @status, @simulated, @recorded_at, @created_at, @updated_at, @updated_by)`,
    ).run(alert);
    created.push(alert);
    hub.broadcast('alert_created', alert);
    notify('emergency_alert', 'Vital sign alert', alert.message, ['clinic', 'admin', 'doctor'], null, patientId);
  }
  return created;
}

export function listAlerts(status?: string): Alert[] {
  return (
    status
      ? db.prepare('SELECT * FROM alerts WHERE status = ? ORDER BY created_at DESC LIMIT 200').all(status)
      : db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 200').all()
  ) as Alert[];
}

export function updateAlert(id: string, status: 'acknowledged' | 'resolved', actor: AuthUser): Alert {
  const find = () => db.prepare('SELECT * FROM alerts WHERE id = ?').get(id) as Alert | undefined;
  const current = find();
  if (!current) throw new HttpError(404, `Alert "${id}" not found`);
  if (current.status === 'resolved' || current.status === status) throw new HttpError(409, `Alert is already ${current.status}`);
  db.prepare('UPDATE alerts SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?').run(status, nowIso(), actor.id, id);
  const alert = find() as Alert;
  hub.broadcast('alert_updated', alert);
  logActivity(actor, `alert_${status}`, alert.message);
  return alert;
}

/* ----------------------------- referrals ---------------------------- */

export type ReferralStatus = 'sent' | 'received' | 'completed' | 'cancelled';

export interface Referral {
  id: string;
  referral_code: string;
  patient_id: string;
  from_clinic: string | null;
  to_hospital: string;
  reason: string;
  urgency: 'routine' | 'urgent' | 'emergency';
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  status: ReferralStatus;
  queue_token_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface NewReferral {
  patient_id: string;
  to_hospital: string;
  reason: string;
  urgency: Referral['urgency'];
}

export function canSeeReferral(user: AuthUser, r: Pick<Referral, 'to_hospital' | 'from_clinic' | 'created_by'>): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'doctor') return !!user.organization && r.to_hospital === user.organization;
  if (user.role === 'hospital') return !user.organization || r.to_hospital === user.organization;
  if (user.role === 'clinic') return r.created_by === user.id || (!!user.organization && r.from_clinic === user.organization);
  return false;
}

export function requireReferral(ref: string, user: AuthUser): Referral {
  const row = db.prepare('SELECT * FROM referrals WHERE id = ? OR referral_code = ?').get(ref, ref.toUpperCase()) as Referral | undefined;
  // Same answer for "missing" and "not yours", so codes cannot be probed.
  if (!row || !canSeeReferral(user, row)) throw new HttpError(404, `Referral "${ref}" not found`);
  return row;
}

export function listReferrals(user: AuthUser): Referral[] {
  const rows = db.prepare('SELECT * FROM referrals ORDER BY created_at DESC').all() as Referral[];
  return rows.filter((r) => canSeeReferral(user, r));
}

export function createReferral(input: NewReferral, actor: AuthUser): Referral {
  const patient = requirePatient(input.patient_id);
  // Snapshot of the latest real measurement; demonstration data is never copied into a referral.
  const latest = listForPatient(patient.id, 20).find((m) => m.source !== 'demonstration');
  const now = nowIso();
  const n = (db.prepare('SELECT COUNT(*) AS c FROM referrals').get() as { c: number }).c + 1;
  const referral: Referral = {
    id: randomUUID(),
    // Sequential part for humans + random suffix so codes cannot be guessed.
    referral_code: `RF-${String(n).padStart(4, '0')}-${randomUUID().slice(0, 4).toUpperCase()}`,
    patient_id: patient.id,
    from_clinic: actor.organization ?? patient.assigned_clinic,
    to_hospital: input.to_hospital,
    reason: input.reason,
    urgency: input.urgency,
    heart_rate: latest?.heart_rate ?? null,
    spo2: latest?.spo2 ?? null,
    temperature: latest?.temperature ?? null,
    status: 'sent',
    queue_token_id: null,
    created_by: actor.id,
    created_at: now,
    updated_at: now,
  };
  db.prepare(
    `INSERT INTO referrals (id, referral_code, patient_id, from_clinic, to_hospital, reason, urgency, heart_rate, spo2, temperature,
                            status, queue_token_id, created_by, created_at, updated_at)
     VALUES (@id, @referral_code, @patient_id, @from_clinic, @to_hospital, @reason, @urgency, @heart_rate, @spo2, @temperature,
             @status, @queue_token_id, @created_by, @created_at, @updated_at)`,
  ).run(referral);
  hub.broadcast('referral_created', referral);
  notify('referral_created', 'New referral', `${referral.referral_code} (${referral.urgency})`, ['hospital', 'doctor'], referral.to_hospital);
  logActivity(actor, 'referral_created', `${referral.referral_code} -> ${referral.to_hospital}`);
  return referral;
}

export function setReferralStatus(ref: string, status: ReferralStatus, actor: AuthUser): Referral {
  const current = requireReferral(ref, actor);
  db.prepare('UPDATE referrals SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), current.id);
  const referral = requireReferral(current.id, actor);
  hub.broadcast('referral_updated', referral);
  logActivity(actor, 'referral_status', `${referral.referral_code} -> ${status}`);
  return referral;
}

/** Hospital retrieves a referral and issues a queue token. Scanning twice returns the same token. */
export function referralToken(ref: string, actor: AuthUser) {
  const referral = requireReferral(ref, actor);
  if (referral.queue_token_id) return { referral, token: requireToken(referral.queue_token_id), created: false };
  if (referral.status === 'cancelled' || referral.status === 'completed') {
    throw new HttpError(409, `Referral is ${referral.status}`);
  }
  // Priority is left "normal": staff set it, nothing is auto-triaged.
  const token = createToken({ token_number: null, patient_id: referral.patient_id, patient_name: null, priority: 'normal' });
  db.prepare('UPDATE referrals SET queue_token_id = ? WHERE id = ?').run(token.id, referral.id);
  return { referral: setReferralStatus(referral.id, 'received', actor), token, created: true };
}

/* --------------------------- offline sync --------------------------- */

export function isDuplicateReading(deviceId: string, clientReadingId: string): boolean {
  return !!db.prepare('SELECT 1 AS x FROM synced_readings WHERE device_id = ? AND client_reading_id = ?').get(deviceId, clientReadingId);
}

export function rememberReading(deviceId: string, clientReadingId: string): void {
  db.prepare('INSERT OR IGNORE INTO synced_readings (device_id, client_reading_id, received_at) VALUES (?, ?, ?)').run(
    deviceId,
    clientReadingId,
    nowIso(),
  );
}
