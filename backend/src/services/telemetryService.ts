import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { telemetrySchema, VITAL_RANGES } from '../types/schemas';
import type { SensorPacketPayload, SensorState } from '../types';
import { hub } from '../websocket/hub';
import { evaluateAlerts, isDuplicateReading, rememberReading } from './careService';
import { resolvePatientForDevice, touchDevice } from './deviceService';
import { insertMeasurement } from './measurementService';

export type TelemetryBody = z.infer<typeof telemetrySchema>;

export interface TelemetryResult {
  accepted: true;
  stored: boolean;
  live: boolean;
  patientId: string | null;
  patientCode: string | null;
  warnings: string[];
  duplicate?: boolean;
  valid: { heartRate: boolean; spo2: boolean; temperature: boolean };
}

function checked(
  value: number | null,
  flag: boolean,
  range: { min: number; max: number },
): number | null {
  if (!flag || value === null || !Number.isFinite(value)) return null;
  if (value < range.min || value > range.max) return null;
  return value;
}

const lastStoredAt = new Map<string, number>();

/**
 * Processes one telemetry packet from the ESP32.
 * Readings that are flagged invalid or out of range are NEVER treated as measurements:
 * they are replaced by null in the broadcast and in the database.
 */
export function ingestTelemetry(body: TelemetryBody, options: { backfill?: boolean } = {}): TelemetryResult {
  const warnings: string[] = [];
  if (body.clientReadingId && isDuplicateReading(body.deviceId, body.clientReadingId)) {
    return {
      accepted: true,
      stored: false,
      live: false,
      duplicate: true,
      patientId: null,
      patientCode: null,
      warnings: ['duplicate clientReadingId ignored'],
      valid: { heartRate: false, spo2: false, temperature: false },
    };
  }

  // Age of the reading (non-zero when the ESP32 replays data buffered during an outage).
  const ageMs =
    body.sentAtMs !== undefined && body.capturedAtMs !== undefined
      ? Math.max(0, body.sentAtMs - body.capturedAtMs)
      : 0;
  const provided = body.timestamp ? Date.parse(body.timestamp) : NaN;
  const tsMs = Number.isFinite(provided) ? provided : Date.now() - ageMs;
  const ts = new Date(tsMs).toISOString();
  const live = !options.backfill && ageMs <= env.ecgStaleBroadcastMs;

  const heartRate = checked(body.heartRate, body.heartRateValid, VITAL_RANGES.heartRate);
  const spo2 = checked(body.spo2, body.spo2Valid, VITAL_RANGES.spo2);
  const temperature = checked(body.temperature, body.temperatureValid, VITAL_RANGES.temperature);
  if (body.heartRateValid && heartRate === null) warnings.push('heartRate out of range; treated as invalid');
  if (body.spo2Valid && spo2 === null) warnings.push('spo2 out of range; treated as invalid');
  if (body.temperatureValid && temperature === null) warnings.push('temperature out of range; treated as invalid');

  const { patient, warning } = resolvePatientForDevice(body.deviceId, body.patientId);
  if (warning) warnings.push(warning);

  const leadOffPlus = body.leadOffPlus ?? false;
  const leadOffMinus = body.leadOffMinus ?? false;

  touchDevice(body.deviceId, {
    wifiSsid: body.wifiSsid,
    lastPacket: { ...body, receivedAt: new Date().toISOString() },
    max30102: body.sensors?.max30102,
    ds18b20: body.sensors?.ds18b20,
    ad8232: body.sensors?.ad8232 ?? (leadOffPlus || leadOffMinus ? ('warning' as SensorState) : undefined),
  });

  if (live) {
    const payload: SensorPacketPayload = {
      device_id: body.deviceId,
      patient_id: patient ? patient.id : null,
      ts,
      heart_rate: heartRate,
      spo2,
      temperature,
      heart_rate_valid: heartRate !== null,
      spo2_valid: spo2 !== null,
      temperature_valid: temperature !== null,
      finger_present: body.fingerPresent ?? null,
      lead_off_plus: leadOffPlus,
      lead_off_minus: leadOffMinus,
      simulated: body.simulated,
      deviceId: body.deviceId,
      patientId: patient ? patient.id : null,
      heartRate,
      temperatureC: temperature,
    };
    hub.broadcast('sensor_update', payload);
  }

  // Persist (throttled) only when there is a patient and at least one valid value.
  let stored = false;
  const hasValid = heartRate !== null || spo2 !== null || temperature !== null;
  if (patient && hasValid) {
    const key = `${body.deviceId}|${patient.id}`;
    const last = lastStoredAt.get(key) ?? 0;
    // Back-filled readings are each kept; only the live stream is throttled.
    if (options.backfill || tsMs - last >= env.telemetryStoreIntervalMs) {
      if (!options.backfill) lastStoredAt.set(key, tsMs);
      try {
        insertMeasurement({
          patient_id: patient.id,
          device_id: body.deviceId,
          heart_rate: heartRate,
          spo2,
          temperature,
          source: body.simulated ? 'demonstration' : 'device',
          created_at: ts,
        });
        stored = true;
      } catch (err) {
        logger.error('Failed to store telemetry measurement', err);
        warnings.push('database error while saving measurement');
      }
    }
  }

  if (patient && hasValid) {
    evaluateAlerts(
      patient.id,
      { heart_rate: heartRate, spo2, temperature },
      { device_id: body.deviceId, simulated: body.simulated, recorded_at: ts },
    );
    // Not remembered after a database error, so the device's retry is processed again.
    if (body.clientReadingId && !warnings.includes('database error while saving measurement')) {
      rememberReading(body.deviceId, body.clientReadingId);
    }
  }

  return {
    accepted: true,
    stored,
    live,
    patientId: patient ? patient.id : null,
    patientCode: patient ? patient.patient_code : null,
    warnings,
    valid: { heartRate: heartRate !== null, spo2: spo2 !== null, temperature: temperature !== null },
  };
}
