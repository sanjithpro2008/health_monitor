import { randomUUID } from 'crypto';
import { db, nowIso } from '../database/db';
import type { ReadingSource, VitalReading } from '../types';

interface MeasurementRow {
  id: string;
  patient_id: string | null;
  device_id: string | null;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  heart_rate_valid: number;
  spo2_valid: number;
  temperature_valid: number;
  source: ReadingSource;
  duration_seconds: number | null;
  created_at: string;
  p_name?: string | null;
  p_code?: string | null;
}

function toReading(row: MeasurementRow): VitalReading {
  const reading: VitalReading = {
    id: row.id,
    patient_id: row.patient_id,
    device_id: row.device_id,
    heart_rate: row.heart_rate,
    spo2: row.spo2,
    temperature: row.temperature,
    heart_rate_valid: !!row.heart_rate_valid,
    spo2_valid: !!row.spo2_valid,
    temperature_valid: !!row.temperature_valid,
    source: row.source,
    duration_seconds: row.duration_seconds,
    created_at: row.created_at,
  };
  if ('p_name' in row) {
    reading.patient = row.p_name ? { name: row.p_name, patient_code: row.p_code ?? '' } : null;
  }
  return reading;
}

export interface NewMeasurement {
  patient_id: string | null;
  device_id: string | null;
  /** Values must already be null when the reading is not valid. */
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  source: ReadingSource;
  duration_seconds?: number | null;
  created_at?: string;
}

export function insertMeasurement(m: NewMeasurement): VitalReading {
  const row: MeasurementRow = {
    id: randomUUID(),
    patient_id: m.patient_id,
    device_id: m.device_id,
    heart_rate: m.heart_rate,
    spo2: m.spo2,
    temperature: m.temperature,
    heart_rate_valid: m.heart_rate !== null ? 1 : 0,
    spo2_valid: m.spo2 !== null ? 1 : 0,
    temperature_valid: m.temperature !== null ? 1 : 0,
    source: m.source,
    duration_seconds: m.duration_seconds ?? null,
    created_at: m.created_at ?? nowIso(),
  };
  db.prepare(
    `INSERT INTO measurements (id, patient_id, device_id, heart_rate, spo2, temperature,
                               heart_rate_valid, spo2_valid, temperature_valid,
                               source, duration_seconds, created_at)
     VALUES (@id, @patient_id, @device_id, @heart_rate, @spo2, @temperature,
             @heart_rate_valid, @spo2_valid, @temperature_valid,
             @source, @duration_seconds, @created_at)`,
  ).run(row);
  return toReading(row);
}

export function listForPatient(patientId: string, limit = 200): VitalReading[] {
  const rows = db
    .prepare('SELECT * FROM measurements WHERE patient_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(patientId, limit) as MeasurementRow[];
  return rows.map(toReading);
}

export function listRecent(limit = 8): VitalReading[] {
  const rows = db
    .prepare(
      `SELECT m.*, p.name AS p_name, p.patient_code AS p_code
       FROM measurements m LEFT JOIN patients p ON p.id = m.patient_id
       ORDER BY m.created_at DESC LIMIT ?`,
    )
    .all(limit) as MeasurementRow[];
  return rows.map(toReading);
}
