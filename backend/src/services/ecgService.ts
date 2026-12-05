import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db } from '../database/db';
import type { EcgSample, EcgSamplesPayload } from '../types';
import { ecgSchema } from '../types/schemas';
import { hub } from '../websocket/hub';
import { resolvePatientForDevice, touchDevice } from './deviceService';

export type EcgBody = z.infer<typeof ecgSchema>;

export interface EcgResult {
  accepted: true;
  stored: boolean;
  live: boolean;
  patientId: string | null;
  sequence: number;
  leadOff: boolean;
  warnings: string[];
}

interface PendingRow {
  device_id: string;
  patient_id: string | null;
  sample_rate: number;
  sequence: number;
  lead_off: number;
  lead_off_plus: number;
  lead_off_minus: number;
  simulated: number;
  sample_count: number;
  samples: string;
  captured_at: string;
}

/** Bounded in-memory buffer: batches wait here for the periodic SQLite flush. */
const writeBuffer: PendingRow[] = [];
const lastSequence = new Map<string, number>();
let droppedBatches = 0;

/**
 * Processes one ECG batch from the ESP32.
 * The request returns as soon as the batch is broadcast and queued for writing,
 * so the HTTP handler never waits for SQLite (keeps the server responsive at ~5-10 batches/s).
 * This is a prototype signal view only - no interpretation or diagnosis is performed.
 */
export function ingestEcg(body: EcgBody): EcgResult {
  const warnings: string[] = [];

  const ageMs =
    body.sentAtMs !== undefined && body.capturedAtMs !== undefined
      ? Math.max(0, body.sentAtMs - body.capturedAtMs)
      : 0;
  const live = ageMs <= env.ecgStaleBroadcastMs;
  const endMs = Date.now() - ageMs;

  const leadOffPlus = body.leadOffPlus ?? false;
  const leadOffMinus = body.leadOffMinus ?? false;
  const leadOff = body.leadOff || leadOffPlus || leadOffMinus;

  const { patient, warning } = resolvePatientForDevice(body.deviceId, body.patientId);
  if (warning) warnings.push(warning);

  // Sequence gap detection (lost batches). A restart of the ESP32 resets the counter.
  const prev = lastSequence.get(body.deviceId);
  if (prev !== undefined && body.sequence > prev + 1) {
    warnings.push(`missed ${body.sequence - prev - 1} ECG batch(es)`);
  }
  lastSequence.set(body.deviceId, body.sequence);

  touchDevice(body.deviceId, { ad8232: leadOff ? 'warning' : 'ok' });

  const n = body.samples.length;
  const stepMs = 1000 / body.sampleRate;
  const samples: EcgSample[] = body.samples.map((value, i) => ({
    t: Math.round(endMs - (n - 1 - i) * stepMs),
    value,
  }));

  if (live) {
    const payload: EcgSamplesPayload = {
      device_id: body.deviceId,
      patient_id: patient ? patient.id : null,
      samples,
      sample_rate: body.sampleRate,
      sequence: body.sequence,
      lead_off: leadOff,
      lead_off_plus: leadOffPlus,
      lead_off_minus: leadOffMinus,
      simulated: body.simulated,
      deviceId: body.deviceId,
      patientId: patient ? patient.id : null,
      sampleRate: body.sampleRate,
      leadOff,
    };
    hub.broadcast('ecg_samples', payload);
  }

  // Only store batches that belong to a patient and have electrodes attached.
  let stored = false;
  if (patient && !leadOff) {
    if (writeBuffer.length >= env.ecgWriteBufferMax) {
      writeBuffer.shift();
      droppedBatches += 1;
      if (droppedBatches % 50 === 1) logger.warn(`ECG write buffer full; dropped ${droppedBatches} batch(es) so far`);
    }
    writeBuffer.push({
      device_id: body.deviceId,
      patient_id: patient.id,
      sample_rate: body.sampleRate,
      sequence: body.sequence,
      lead_off: 0,
      lead_off_plus: 0,
      lead_off_minus: 0,
      simulated: body.simulated ? 1 : 0,
      sample_count: n,
      samples: JSON.stringify(body.samples),
      captured_at: new Date(endMs).toISOString(),
    });
    stored = true;
  }

  return { accepted: true, stored, live, patientId: patient ? patient.id : null, sequence: body.sequence, leadOff, warnings };
}

/** Writes buffered ECG batches to SQLite in one transaction and prunes old rows. */
export function flushEcgBuffer(): number {
  if (writeBuffer.length === 0) return 0;
  const rows = writeBuffer.splice(0, writeBuffer.length);
  try {
    const insert = db.prepare(
      `INSERT INTO ecg_batches (device_id, patient_id, sample_rate, sequence, lead_off, lead_off_plus,
                                lead_off_minus, simulated, sample_count, samples, captured_at)
       VALUES (@device_id, @patient_id, @sample_rate, @sequence, @lead_off, @lead_off_plus,
               @lead_off_minus, @simulated, @sample_count, @samples, @captured_at)`,
    );
    db.transaction((items: PendingRow[]) => {
      for (const row of items) insert.run(row);
    })(rows);
    db.prepare('DELETE FROM ecg_batches WHERE id <= (SELECT MAX(id) FROM ecg_batches) - ?').run(env.ecgMaxStoredBatches);
  } catch (err) {
    logger.error('Failed to flush ECG batches', err);
  }
  return rows.length;
}

let writer: NodeJS.Timeout | null = null;

export function startEcgWriter(): void {
  if (writer) return;
  writer = setInterval(flushEcgBuffer, 1000);
  writer.unref();
}

export function stopEcgWriter(): void {
  if (writer) clearInterval(writer);
  writer = null;
  flushEcgBuffer();
}

interface EcgRow {
  id: number;
  device_id: string;
  patient_id: string | null;
  sample_rate: number;
  sequence: number;
  simulated: number;
  sample_count: number;
  samples: string;
  captured_at: string;
}

/** Latest stored ECG batches of a patient (newest first). */
export function listEcgForPatient(patientId: string, limit = 20) {
  flushEcgBuffer();
  const rows = db
    .prepare('SELECT * FROM ecg_batches WHERE patient_id = ? ORDER BY id DESC LIMIT ?')
    .all(patientId, limit) as EcgRow[];
  return rows.map((r) => ({
    id: r.id,
    device_id: r.device_id,
    patient_id: r.patient_id,
    sample_rate: r.sample_rate,
    sequence: r.sequence,
    simulated: !!r.simulated,
    sample_count: r.sample_count,
    samples: JSON.parse(r.samples) as number[],
    captured_at: r.captured_at,
  }));
}
