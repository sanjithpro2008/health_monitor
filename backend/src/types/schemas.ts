import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/** Plausible physiological ranges. Anything outside is rejected / treated as invalid. */
export const VITAL_RANGES = {
  heartRate: { min: 25, max: 250 },
  spo2: { min: 50, max: 100 },
  temperature: { min: 25, max: 45 }, // degrees Celsius, contact sensor
} as const;

const emptyToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const numeric = (v: unknown) => {
  if (v === '' || v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return v;
};

const text = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optInt = (min: number, max: number) =>
  z.preprocess(numeric, z.number().int().min(min).max(max).nullable());
const optNum = (min: number, max: number) =>
  z.preprocess(numeric, z.number().min(min).max(max).nullable());

const hr = optNum(VITAL_RANGES.heartRate.min, VITAL_RANGES.heartRate.max);
const spo2 = optNum(VITAL_RANGES.spo2.min, VITAL_RANGES.spo2.max);
const temp = optNum(VITAL_RANGES.temperature.min, VITAL_RANGES.temperature.max);

/* ------------------------------------------------------------------ */
/* Auth + users                                                        */
/* ------------------------------------------------------------------ */

const roleEnum = z.enum(['clinic', 'ambulance', 'hospital', 'admin', 'doctor']);

export const loginSchema = z.object({
  username: z.string({ required_error: 'username is required' }).trim().min(1, 'username is required').max(64),
  password: z.string({ required_error: 'password is required' }).min(1, 'password is required').max(200),
});

export const userCreateSchema = z.object({
  username: z
    .string({ required_error: 'username is required' })
    .trim()
    .regex(/^[A-Za-z0-9._-]{3,32}$/, 'username must be 3-32 letters, digits, ".", "_" or "-"'),
  password: z.string({ required_error: 'password is required' }).min(8, 'password must be at least 8 characters').max(200),
  full_name: z.string({ required_error: 'full_name is required' }).trim().min(1, 'full_name is required').max(120),
  role: roleEnum,
  organization: text(120),
});

export const userPatchSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120).optional(),
    role: roleEnum.optional(),
    organization: z.string().trim().max(120).nullable().optional(),
    is_active: z.boolean().optional(),
    password: z.string().min(8, 'password must be at least 8 characters').max(200).optional(),
  })
  .refine((u) => Object.values(u).some((v) => v !== undefined), { message: 'nothing to update' });

/* ------------------------------------------------------------------ */
/* Patients                                                            */
/* ------------------------------------------------------------------ */

export const patientCreateSchema = z.object({
  name: z.string({ required_error: 'name is required' }).trim().min(1, 'name is required').max(120),
  age: optInt(0, 130),
  gender: text(20),
  contact_number: text(30),
  address: text(300),
  emergency_contact: text(120),
  medical_notes: text(2000),
  assigned_clinic: text(120),
  /** Optional custom ID (e.g. "P001" to match the ESP32 default). Auto-generated (RC-0001) if omitted. */
  patient_code: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{2,20}$/, 'patient_code must be 2-20 letters, digits, "-" or "_"')
      .nullable(),
  ),
});

/* ------------------------------------------------------------------ */
/* Readings                                                            */
/* ------------------------------------------------------------------ */

export const readingCreateSchema = z
  .object({
    patient_id: z.string({ required_error: 'patient_id is required' }).trim().min(1, 'patient_id is required'),
    heart_rate: hr,
    spo2,
    temperature: temp,
    source: z.enum(['device', 'manual', 'demonstration']).default('manual'),
    duration_seconds: optInt(0, 86_400),
  })
  .refine((r) => r.heart_rate !== null || r.spo2 !== null || r.temperature !== null, {
    message: 'at least one of heart_rate, spo2 or temperature is required',
  });

/* ------------------------------------------------------------------ */
/* Queue                                                               */
/* ------------------------------------------------------------------ */

const queueStatus = z.enum(['waiting', 'attending', 'completed', 'cancelled']);
const queuePriority = z.enum(['normal', 'priority']);

export const queueCreateSchema = z
  .object({
    token_number: optInt(1, 1_000_000),
    patient_id: text(64),
    patient_name: text(120),
    priority: queuePriority.default('normal'),
  })
  .refine((q) => q.patient_id !== null || q.patient_name !== null, {
    message: 'patient_id or patient_name is required',
  });

export const queueStatusSchema = z.object({ status: queueStatus });
export const queuePrioritySchema = z.object({ priority: queuePriority });
export const queuePatchSchema = z
  .object({ status: queueStatus.optional(), priority: queuePriority.optional() })
  .refine((q) => q.status !== undefined || q.priority !== undefined, {
    message: 'status or priority is required',
  });
export const callNextSchema = z.object({ complete_current: z.boolean().default(false) });

/* ------------------------------------------------------------------ */
/* Ambulance / transfers                                               */
/* ------------------------------------------------------------------ */

export const ambulanceCreateSchema = z
  .object({
    /** Registered patient (id or patient code). When given, name/age/gender/vitals/ECG availability are filled from the record. */
    patient_id: text(64),
    patient_name: text(120),
    age: optInt(0, 130),
    gender: text(20),
    sending_clinic: text(120),
    receiving_hospital: text(120),
    ambulance_id: text(40),
    eta_minutes: optInt(0, 1440),
    heart_rate: hr,
    spo2,
    temperature: temp,
    ecg_available: z.boolean().default(false),
    emergency_notes: text(2000),
    additional_info: text(2000),
  })
  .refine((t) => t.patient_id !== null || t.patient_name !== null, {
    message: 'patient_id or patient_name is required',
  });

const transferStatus = z.enum(['assigned', 'accepted', 'picked_up', 'on_the_way', 'arrived', 'completed']);

/** Hospital sends arrival_status, the ambulance crew sends transfer_status. */
export const ambulanceStatusSchema = z
  .object({
    arrival_status: z.enum(['incoming', 'acknowledged', 'arrived']).optional(),
    transfer_status: transferStatus.optional(),
  })
  .refine((b) => b.arrival_status !== undefined || b.transfer_status !== undefined, {
    message: 'arrival_status or transfer_status is required',
  });

/* ------------------------------------------------------------------ */
/* Device (ESP32) payloads - camelCase as in the project API contract  */
/* ------------------------------------------------------------------ */

const sensorState = z.enum(['ok', 'warning', 'error', 'unknown']);
const deviceId = z.string({ required_error: 'deviceId is required' }).trim().min(1, 'deviceId is required').max(64);
const optPatientId = z.preprocess(emptyToNull, z.string().trim().max(64).nullable());
const optNumber = z.preprocess((v) => (v === undefined ? null : v), z.number().finite().nullable());

export const telemetrySchema = z.object({
  deviceId,
  patientId: optPatientId,
  timestamp: z.string().max(40).optional(),
  /** Unique per reading; a repeated value from the same device is ignored. */
  clientReadingId: z.string().min(1).max(64).optional(),
  heartRate: optNumber,
  spo2: optNumber,
  temperature: optNumber,
  heartRateValid: z.boolean().default(false),
  spo2Valid: z.boolean().default(false),
  temperatureValid: z.boolean().default(false),
  fingerPresent: z.boolean().optional(),
  leadOffPlus: z.boolean().optional(),
  leadOffMinus: z.boolean().optional(),
  wifiSsid: z.string().max(64).optional(),
  rssi: z.number().optional(),
  firmware: z.string().max(32).optional(),
  sensors: z
    .object({
      max30102: sensorState.optional(),
      ad8232: sensorState.optional(),
      ds18b20: sensorState.optional(),
    })
    .optional(),
  /** Device millis() when the reading was taken / when it was sent (for buffered replays). */
  capturedAtMs: z.number().int().nonnegative().optional(),
  sentAtMs: z.number().int().nonnegative().optional(),
  /** Must be true for synthetic data (simulator). Such data is labelled, never passed off as real. */
  simulated: z.boolean().default(false),
});

export const ecgSchema = z.object({
  deviceId,
  patientId: optPatientId,
  sampleRate: z.number().int().min(10).max(1000).default(250),
  sequence: z.number().int().nonnegative(),
  leadOff: z.boolean().default(false),
  leadOffPlus: z.boolean().optional(),
  leadOffMinus: z.boolean().optional(),
  samples: z
    .array(z.number().int().min(0, 'ECG samples are 12-bit ADC values (0-4095)').max(4095))
    .min(1, 'samples must not be empty')
    .max(500, 'at most 500 samples per batch'),
  capturedAtMs: z.number().int().nonnegative().optional(),
  sentAtMs: z.number().int().nonnegative().optional(),
  simulated: z.boolean().default(false),
});

export const activePatientSchema = z.object({
  deviceId,
  patientId: optPatientId,
});

export const deviceButtonSchema = z.object({
  deviceId,
  action: z.enum(['generate_token', 'next_patient', 'acknowledge']),
  completeCurrent: z.boolean().default(true),
});
