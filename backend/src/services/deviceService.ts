import { randomUUID } from 'crypto';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import type { DeviceInfo, Patient, SensorState } from '../types';
import { hub } from '../websocket/hub';
import { findPatient, requirePatient } from './patientService';

interface DeviceRow {
  id: string;
  device_id: string;
  device_label: string | null;
  is_connected: number;
  wifi_ssid: string | null;
  last_packet: string | null;
  max30102_status: string | null;
  ad8232_status: string | null;
  ds18b20_status: string | null;
  active_patient_id: string | null;
  last_seen_at: string | null;
  created_at: string;
}

function toInfo(row: DeviceRow): DeviceInfo {
  const seen = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
  const connected = !!row.is_connected && Date.now() - seen < env.deviceTimeoutMs;
  let packet: Record<string, unknown> | null = null;
  if (row.last_packet) {
    try {
      packet = JSON.parse(row.last_packet) as Record<string, unknown>;
    } catch {
      packet = null;
    }
  }
  return {
    id: row.id,
    device_id: row.device_id,
    device_label: row.device_label,
    is_connected: connected,
    wifi_ssid: row.wifi_ssid,
    last_packet: packet,
    max30102_status: row.max30102_status,
    ad8232_status: row.ad8232_status,
    ds18b20_status: row.ds18b20_status,
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
    active_patient_id: row.active_patient_id,
  };
}

function getRow(deviceId: string): DeviceRow | undefined {
  return db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId) as DeviceRow | undefined;
}

function ensureRow(deviceId: string): DeviceRow {
  let row = getRow(deviceId);
  if (!row) {
    db.prepare(
      `INSERT INTO devices (id, device_id, device_label, is_connected, created_at)
       VALUES (?, ?, ?, 0, ?)`,
    ).run(randomUUID(), deviceId, deviceId, nowIso());
    row = getRow(deviceId) as DeviceRow;
    logger.info(`New device registered: ${deviceId}`);
  }
  return row;
}

export function listDevices(): DeviceInfo[] {
  const rows = db.prepare('SELECT * FROM devices ORDER BY device_id').all() as DeviceRow[];
  return rows.map(toInfo);
}

export function getDevice(deviceId: string): DeviceInfo | null {
  const row = getRow(deviceId);
  return row ? toInfo(row) : null;
}

export interface TouchFields {
  wifiSsid?: string;
  lastPacket?: Record<string, unknown>;
  max30102?: SensorState;
  ad8232?: SensorState;
  ds18b20?: SensorState;
}

const lastBroadcast = new Map<string, number>();
const DEVICE_STATUS_REFRESH_MS = 5_000;

/** Marks a device as alive, stores its latest status and broadcasts device_status when useful. */
export function touchDevice(deviceId: string, fields: TouchFields = {}): DeviceInfo {
  const before = ensureRow(deviceId);
  const wasConnected = toInfo(before).is_connected;

  db.prepare(
    `UPDATE devices SET
       is_connected    = 1,
       last_seen_at    = @seen,
       wifi_ssid       = COALESCE(@wifi, wifi_ssid),
       last_packet     = COALESCE(@packet, last_packet),
       max30102_status = COALESCE(@max, max30102_status),
       ad8232_status   = COALESCE(@ad, ad8232_status),
       ds18b20_status  = COALESCE(@ds, ds18b20_status)
     WHERE device_id = @id`,
  ).run({
    id: deviceId,
    seen: nowIso(),
    wifi: fields.wifiSsid ?? null,
    packet: fields.lastPacket ? JSON.stringify(fields.lastPacket) : null,
    max: fields.max30102 ?? null,
    ad: fields.ad8232 ?? null,
    ds: fields.ds18b20 ?? null,
  });

  const info = toInfo(getRow(deviceId) as DeviceRow);
  const statusChanged =
    before.max30102_status !== info.max30102_status ||
    before.ad8232_status !== info.ad8232_status ||
    before.ds18b20_status !== info.ds18b20_status ||
    before.wifi_ssid !== info.wifi_ssid;
  const last = lastBroadcast.get(deviceId) ?? 0;
  if (!wasConnected || statusChanged || Date.now() - last > DEVICE_STATUS_REFRESH_MS) {
    lastBroadcast.set(deviceId, Date.now());
    if (!wasConnected) logger.info(`Device connected: ${deviceId}`);
    hub.broadcast('device_status', info);
  }
  return info;
}

/** Marks devices that stopped reporting as disconnected and tells the frontend. */
export function sweepStaleDevices(): void {
  const rows = db.prepare('SELECT * FROM devices WHERE is_connected = 1').all() as DeviceRow[];
  for (const row of rows) {
    const seen = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
    if (Date.now() - seen >= env.deviceTimeoutMs) {
      db.prepare('UPDATE devices SET is_connected = 0 WHERE device_id = ?').run(row.device_id);
      logger.warn(`Device disconnected (no data for ${env.deviceTimeoutMs} ms): ${row.device_id}`);
      hub.broadcast('device_status', toInfo({ ...row, is_connected: 0 }));
    }
  }
}

export function setActivePatient(deviceId: string, patientRef: string | null): DeviceInfo {
  ensureRow(deviceId);
  let patientId: string | null = null;
  if (patientRef) patientId = requirePatient(patientRef).id;
  db.prepare('UPDATE devices SET active_patient_id = ? WHERE device_id = ?').run(patientId, deviceId);
  const info = toInfo(getRow(deviceId) as DeviceRow);
  hub.broadcast('device_status', info);
  return info;
}

export interface PatientResolution {
  patient: Patient | null;
  warning: string | null;
}

/**
 * Which patient do readings from this device belong to?
 * 1. a patient ID sent by the device (if it is registered),
 * 2. otherwise the patient staff selected for the device (PUT /api/device/active-patient).
 */
export function resolvePatientForDevice(deviceId: string, explicit: string | null): PatientResolution {
  if (explicit) {
    const patient = findPatient(explicit);
    if (patient) return { patient, warning: null };
    return { patient: null, warning: `patient "${explicit}" is not registered; reading was not saved` };
  }
  const row = getRow(deviceId);
  if (row?.active_patient_id) {
    const patient = findPatient(row.active_patient_id);
    if (patient) return { patient, warning: null };
  }
  return { patient: null, warning: 'no patient assigned to this device; reading was not saved' };
}

export function requireDevice(deviceId: string): DeviceInfo {
  const info = getDevice(deviceId);
  if (!info) throw new HttpError(404, `Device "${deviceId}" not found`);
  return info;
}
