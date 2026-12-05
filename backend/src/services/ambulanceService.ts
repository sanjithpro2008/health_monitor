import { randomUUID } from 'crypto';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import {
  type AmbulanceTransfer,
  type ArrivalStatus,
  type AuthUser,
  type Role,
  TRANSFER_STATUSES,
  type TransferStatus,
} from '../types';
import { hub } from '../websocket/hub';
import { logActivity } from './authService';
import { listEcgForPatient } from './ecgService';
import { listForPatient } from './measurementService';
import { requirePatient } from './patientService';

interface AmbulanceRow extends Omit<AmbulanceTransfer, 'ecg_available'> {
  ecg_available: number;
}

export interface NewTransfer {
  patient_id: string | null;
  patient_name: string | null;
  age: number | null;
  gender: string | null;
  sending_clinic: string | null;
  receiving_hospital: string | null;
  ambulance_id: string | null;
  eta_minutes: number | null;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  ecg_available: boolean;
  emergency_notes: string | null;
  additional_info: string | null;
}

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  assigned: 'Assigned',
  accepted: 'Accepted',
  picked_up: 'Patient Picked Up',
  on_the_way: 'On the Way',
  arrived: 'Arrived at Hospital',
  completed: 'Completed',
};

function toTransfer(row: AmbulanceRow): AmbulanceTransfer {
  return { ...row, ecg_available: !!row.ecg_available };
}

function getRow(ref: string): AmbulanceRow | undefined {
  return db.prepare('SELECT * FROM incoming_ambulance WHERE id = ? OR transfer_id = ?').get(ref, ref) as
    | AmbulanceRow
    | undefined;
}

/* ------------------------------------------------------------------ */
/* Who may see which transfer                                          */
/* ------------------------------------------------------------------ */

/** Hospital staff see transfers addressed to their hospital, ambulance crews their own unit (plus unassigned), clinics their own. */
export function canAccess(user: AuthUser | undefined, t: AmbulanceTransfer): boolean {
  if (!user || user.role === 'admin') return true;
  const org = user.organization;
  switch (user.role) {
    case 'hospital':
      return !org || t.receiving_hospital === null || t.receiving_hospital === org;
    case 'ambulance':
      return !org || t.ambulance_id === null || t.ambulance_id === org;
    case 'clinic':
      return t.created_by === user.id || (!!org && t.sending_clinic === org);
    default:
      return false;
  }
}

export function requireTransfer(ref: string, user?: AuthUser): AmbulanceTransfer {
  const row = getRow(ref);
  if (!row) throw new HttpError(404, `Incoming ambulance record "${ref}" not found`);
  const transfer = toTransfer(row);
  if (!canAccess(user, transfer)) throw new HttpError(403, 'This transfer is not assigned to your organization');
  return transfer;
}

export function listTransfers(user?: AuthUser): AmbulanceTransfer[] {
  const rows = db.prepare('SELECT * FROM incoming_ambulance ORDER BY created_at DESC').all() as AmbulanceRow[];
  return rows.map(toTransfer).filter((t) => canAccess(user, t));
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

interface NotifyInput {
  kind: string;
  title: string;
  message: string;
  audience: Role[];
  /** Restrict to users of one organisation (hospital / clinic / ambulance unit); null = whole role. */
  organization?: string | null;
  transfer_id?: string | null;
}

function notify(input: NotifyInput): void {
  hub.broadcast('notification', {
    id: randomUUID(),
    ts: nowIso(),
    organization: null,
    transfer_id: null,
    ...input,
  });
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

function newTransferId(): string {
  const day = nowIso().slice(0, 10).replace(/-/g, '');
  const prefix = `TRF-${day}-`;
  const row = db.prepare('SELECT COUNT(*) AS c FROM incoming_ambulance WHERE transfer_id LIKE ?').get(`${prefix}%`) as {
    c: number;
  };
  let n = row.c + 1;
  let id = `${prefix}${String(n).padStart(4, '0')}`;
  while (db.prepare('SELECT 1 FROM incoming_ambulance WHERE transfer_id = ?').get(id)) {
    n += 1;
    id = `${prefix}${String(n).padStart(4, '0')}`;
  }
  return id;
}

export function createTransfer(input: NewTransfer, actor?: AuthUser): AmbulanceTransfer {
  let { patient_name, age, gender, heart_rate, spo2, temperature, ecg_available } = input;
  let patientId: string | null = null;
  let patientCode: string | null = null;
  let clinic = input.sending_clinic;

  if (input.patient_id) {
    const patient = requirePatient(input.patient_id);
    patientId = patient.id;
    patientCode = patient.patient_code;
    patient_name = patient_name ?? patient.name;
    age = age ?? patient.age;
    gender = gender ?? patient.gender;
    clinic = clinic ?? patient.assigned_clinic;

    // Attach whatever the sensors actually measured. Missing or invalid values stay null ("Not Available"), never 0.
    if (heart_rate === null && spo2 === null && temperature === null) {
      const latest = listForPatient(patient.id, 1)[0];
      if (latest && latest.source !== 'demonstration') {
        heart_rate = latest.heart_rate_valid ? latest.heart_rate : null;
        spo2 = latest.spo2_valid ? latest.spo2 : null;
        temperature = latest.temperature_valid ? latest.temperature : null;
      }
    }
    if (!ecg_available) ecg_available = listEcgForPatient(patient.id, 1).length > 0;
  }
  if (!patient_name) throw new HttpError(400, 'patient_id or patient_name is required');
  if (!clinic && actor?.role === 'clinic') clinic = actor.organization;

  const now = nowIso();
  const row = {
    id: randomUUID(),
    transfer_id: newTransferId(),
    patient_id: patientId,
    patient_code: patientCode,
    patient_name,
    age,
    gender,
    sending_clinic: clinic,
    receiving_hospital: input.receiving_hospital,
    ambulance_id: input.ambulance_id,
    eta_minutes: input.eta_minutes,
    arrival_status: 'incoming' as ArrivalStatus,
    transfer_status: 'assigned' as TransferStatus,
    heart_rate,
    spo2,
    temperature,
    ecg_available: ecg_available ? 1 : 0,
    emergency_notes: input.emergency_notes,
    additional_info: input.additional_info,
    created_by: actor?.id ?? null,
    acknowledged_at: null,
    created_at: now,
    updated_at: now,
  };
  db.prepare(
    `INSERT INTO incoming_ambulance (id, transfer_id, patient_id, patient_code, patient_name, age, gender, sending_clinic,
                                     receiving_hospital, ambulance_id, eta_minutes, arrival_status, transfer_status,
                                     heart_rate, spo2, temperature, ecg_available, emergency_notes, additional_info,
                                     created_by, acknowledged_at, created_at, updated_at)
     VALUES (@id, @transfer_id, @patient_id, @patient_code, @patient_name, @age, @gender, @sending_clinic,
             @receiving_hospital, @ambulance_id, @eta_minutes, @arrival_status, @transfer_status,
             @heart_rate, @spo2, @temperature, @ecg_available, @emergency_notes, @additional_info,
             @created_by, @acknowledged_at, @created_at, @updated_at)`,
  ).run(row);

  const transfer = toTransfer(row as unknown as AmbulanceRow);
  hub.broadcast('ambulance_patient', transfer);
  notify({
    kind: 'transfer_created',
    title: 'New patient transfer',
    message: `${transfer.patient_name} from ${transfer.sending_clinic ?? 'a clinic'}${
      transfer.eta_minutes != null ? ` - ETA ${transfer.eta_minutes} min` : ''
    } (${transfer.transfer_id})`,
    audience: ['hospital', 'ambulance'],
    organization: null,
    transfer_id: transfer.transfer_id,
  });
  logActivity(actor ?? null, 'transfer_created', `${transfer.transfer_id} ${transfer.patient_name} -> ${transfer.receiving_hospital ?? 'unspecified hospital'}`);
  return transfer;
}

/* ------------------------------------------------------------------ */
/* Status updates                                                      */
/* ------------------------------------------------------------------ */

function broadcastStatus(transfer: AmbulanceTransfer, previous: { transfer: TransferStatus; arrival: ArrivalStatus }): void {
  hub.broadcast('transfer_status_update', {
    id: transfer.id,
    transfer_id: transfer.transfer_id,
    patient_name: transfer.patient_name,
    ambulance_id: transfer.ambulance_id,
    receiving_hospital: transfer.receiving_hospital,
    sending_clinic: transfer.sending_clinic,
    transfer_status: transfer.transfer_status,
    previous_transfer_status: previous.transfer,
    arrival_status: transfer.arrival_status,
    previous_arrival_status: previous.arrival,
    updated_at: transfer.updated_at,
    transfer,
  });
  // Existing consumers (hospital list) listen to ambulance_patient.
  hub.broadcast('ambulance_patient', transfer);
}

/** Ambulance workflow: only the next step is allowed (Assigned -> Accepted -> ... -> Completed). */
export function updateTransferStatus(ref: string, status: TransferStatus, actor?: AuthUser): AmbulanceTransfer {
  const current = requireTransfer(ref, actor);
  const from = TRANSFER_STATUSES.indexOf(current.transfer_status);
  const to = TRANSFER_STATUSES.indexOf(status);
  if (to === from) throw new HttpError(409, `Transfer is already "${TRANSFER_STATUS_LABELS[status]}"`);
  if (to !== from + 1) {
    throw new HttpError(
      409,
      `Cannot move from "${TRANSFER_STATUS_LABELS[current.transfer_status]}" to "${TRANSFER_STATUS_LABELS[status]}". Next step: "${
        TRANSFER_STATUS_LABELS[TRANSFER_STATUSES[from + 1]] ?? 'none (already completed)'
      }".`,
    );
  }

  let ambulanceId = current.ambulance_id;
  if (status === 'accepted' && !ambulanceId && actor?.role === 'ambulance') ambulanceId = actor.organization;
  // A physically arrived patient is also "arrived" for the hospital queue of incoming patients.
  const arrival: ArrivalStatus =
    status === 'arrived' || status === 'completed' ? 'arrived' : current.arrival_status;

  db.prepare(
    `UPDATE incoming_ambulance SET transfer_status = @status, ambulance_id = @ambulance_id,
                                   arrival_status = @arrival, updated_at = @now WHERE id = @id`,
  ).run({ id: current.id, status, ambulance_id: ambulanceId, arrival, now: nowIso() });

  const transfer = requireTransfer(current.id);
  broadcastStatus(transfer, { transfer: current.transfer_status, arrival: current.arrival_status });
  const label = TRANSFER_STATUS_LABELS[status];
  notify({
    kind: 'transfer_status',
    title: `Transfer ${label}`,
    message: `${transfer.patient_name} (${transfer.transfer_id}): ${label}`,
    audience: ['hospital', 'clinic'],
    organization: null,
    transfer_id: transfer.transfer_id,
  });
  logActivity(actor ?? null, 'transfer_status', `${transfer.transfer_id} -> ${label}`);
  return transfer;
}

/** Hospital side: acknowledge the incoming patient or confirm arrival. */
export function updateArrivalStatus(ref: string, status: ArrivalStatus, actor?: AuthUser): AmbulanceTransfer {
  const current = requireTransfer(ref, actor);
  const transferStatus: TransferStatus =
    status === 'arrived' && TRANSFER_STATUSES.indexOf(current.transfer_status) < TRANSFER_STATUSES.indexOf('arrived')
      ? 'arrived'
      : current.transfer_status;

  db.prepare(
    `UPDATE incoming_ambulance SET
       arrival_status  = @status,
       transfer_status = @transfer_status,
       acknowledged_at = CASE WHEN @status = 'acknowledged' THEN COALESCE(acknowledged_at, @now)
                              ELSE acknowledged_at END,
       updated_at      = @now
     WHERE id = @id`,
  ).run({ id: current.id, status, transfer_status: transferStatus, now: nowIso() });

  const transfer = requireTransfer(current.id);
  broadcastStatus(transfer, { transfer: current.transfer_status, arrival: current.arrival_status });
  if (status !== current.arrival_status) {
    notify({
      kind: 'hospital_update',
      title: status === 'acknowledged' ? 'Hospital acknowledged patient' : 'Patient arrival confirmed',
      message: `${transfer.patient_name} (${transfer.transfer_id ?? 'transfer'}): ${status}`,
      audience: ['clinic', 'ambulance'],
      organization: null,
      transfer_id: transfer.transfer_id,
    });
  }
  logActivity(actor ?? null, 'arrival_status', `${transfer.transfer_id ?? transfer.id} -> ${status}`);
  return transfer;
}

/** Used by the ESP32 "acknowledge" button: acknowledges the oldest transfer still marked incoming. */
export function acknowledgeOldestIncoming(): AmbulanceTransfer | null {
  const row = db
    .prepare(`SELECT id FROM incoming_ambulance WHERE arrival_status = 'incoming' ORDER BY created_at ASC LIMIT 1`)
    .get() as { id: string } | undefined;
  return row ? updateArrivalStatus(row.id, 'acknowledged') : null;
}
