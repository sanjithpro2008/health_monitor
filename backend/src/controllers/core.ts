import type { Request, Response } from 'express';
import { env } from '../config/env';
import { db } from '../database/db';
import { createPatient, findPatient, listPatients, nextPatientCode, requirePatient } from '../services/patientService';
import type { PatientInput } from '../services/patientService';
import { listEcgForPatient } from '../services/ecgService';
import { insertMeasurement, listForPatient, listRecent } from '../services/measurementService';
import { listDevices } from '../services/deviceService';
import { evaluateAlerts } from '../services/careService';
import { hub } from '../websocket/hub';

/** Parses ?limit= with a default and an upper bound. */
export function limitParam(value: unknown, fallback: number, max = 1000): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

/* ---------------------------- health ---------------------------- */

export function health(_req: Request, res: Response): void {
  let database = 'ok';
  try {
    db.prepare('SELECT 1').get();
  } catch {
    database = 'error';
  }
  const devices = listDevices();
  res.status(database === 'ok' ? 200 : 503).json({
    status: database === 'ok' ? 'ok' : 'degraded',
    service: 'ruralcare-backend',
    version: env.version,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
    websocket: { path: '/ws', clients: hub.clientCount() },
    devices: { total: devices.length, connected: devices.filter((d) => d.is_connected).length },
  });
}

/* ---------------------------- patients -------------------------- */

export function patientsList(req: Request, res: Response): void {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  res.json(listPatients(search, limitParam(req.query.limit, 500)));
}

export function patientsCreate(req: Request, res: Response): void {
  res.status(201).json(createPatient(req.body as PatientInput));
}

export function patientsNextCode(_req: Request, res: Response): void {
  res.json(nextPatientCode());
}

export function patientsGet(req: Request, res: Response): void {
  res.json(requirePatient(req.params.id));
}

export function patientsHistory(req: Request, res: Response): void {
  const patient = requirePatient(req.params.id);
  res.json(listForPatient(patient.id, limitParam(req.query.limit, 200)));
}

export function patientsEcg(req: Request, res: Response): void {
  const patient = requirePatient(req.params.id);
  res.json(listEcgForPatient(patient.id, limitParam(req.query.limit, 20, 200)));
}

/* --------------------------- readings --------------------------- */

export function readingsRecent(req: Request, res: Response): void {
  res.json(listRecent(limitParam(req.query.limit, 8, 200)));
}

interface ReadingBody {
  patient_id: string;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  source: 'device' | 'manual' | 'demonstration';
  duration_seconds: number | null;
}

/** Manually entered (or frontend-saved) reading; the schema already enforced plausible ranges. */
export function readingsCreate(req: Request, res: Response): void {
  const body = req.body as ReadingBody;
  const patient = requirePatient(body.patient_id);
  const reading = insertMeasurement({
    patient_id: patient.id,
    device_id: null,
    heart_rate: body.heart_rate,
    spo2: body.spo2,
    temperature: body.temperature,
    source: body.source,
    duration_seconds: body.duration_seconds,
  });
  evaluateAlerts(
    patient.id,
    { heart_rate: body.heart_rate, spo2: body.spo2, temperature: body.temperature },
    { device_id: null, simulated: body.source === 'demonstration' },
  );
  res.status(201).json(reading);
}

export { findPatient };
