/**
 * Domain types. Field names (snake_case) mirror the Bolt frontend's src/types/index.ts
 * so REST responses and WebSocket payloads can be consumed without mapping.
 */

export type QueueStatus = 'waiting' | 'attending' | 'completed' | 'cancelled';
export type QueuePriority = 'normal' | 'priority';
export type ArrivalStatus = 'incoming' | 'acknowledged' | 'arrived';
/** Ambulance workflow: Assigned -> Accepted -> Patient Picked Up -> On the Way -> Arrived at Hospital -> Completed. */
export type TransferStatus = 'assigned' | 'accepted' | 'picked_up' | 'on_the_way' | 'arrived' | 'completed';
export const TRANSFER_STATUSES: TransferStatus[] = [
  'assigned',
  'accepted',
  'picked_up',
  'on_the_way',
  'arrived',
  'completed',
];
export type Role = 'clinic' | 'ambulance' | 'hospital' | 'admin' | 'doctor';
export const ROLES: Role[] = ['clinic', 'ambulance', 'hospital', 'admin', 'doctor'];
export type ReadingSource = 'device' | 'manual' | 'demonstration';
export type SensorState = 'ok' | 'warning' | 'error' | 'unknown';

export interface Patient {
  id: string;
  patient_code: string;
  name: string;
  age: number | null;
  gender: string | null;
  contact_number: string | null;
  address: string | null;
  emergency_contact: string | null;
  medical_notes: string | null;
  assigned_clinic: string | null;
  created_at: string;
}

export interface VitalReading {
  id: string;
  patient_id: string | null;
  device_id: string | null;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  heart_rate_valid: boolean;
  spo2_valid: boolean;
  temperature_valid: boolean;
  source: ReadingSource;
  duration_seconds: number | null;
  created_at: string;
  patient?: { name: string; patient_code: string } | null;
}

export interface QueueToken {
  id: string;
  token_number: number;
  patient_id: string | null;
  patient_name: string;
  status: QueueStatus;
  priority: QueuePriority;
  called_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface AmbulanceTransfer {
  id: string;
  /** Human-readable unique transfer ID, e.g. TRF-20261204-0001 */
  transfer_id: string | null;
  patient_id: string | null;
  patient_code: string | null;
  patient_name: string;
  age: number | null;
  gender: string | null;
  sending_clinic: string | null;
  receiving_hospital: string | null;
  ambulance_id: string | null;
  eta_minutes: number | null;
  /** Hospital side: incoming -> acknowledged -> arrived */
  arrival_status: ArrivalStatus;
  /** Ambulance side: assigned -> accepted -> picked_up -> on_the_way -> arrived -> completed */
  transfer_status: TransferStatus;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  ecg_available: boolean;
  emergency_notes: string | null;
  additional_info: string | null;
  created_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface DeviceInfo {
  id: string;
  device_id: string;
  device_label: string | null;
  is_connected: boolean;
  wifi_ssid: string | null;
  last_packet: Record<string, unknown> | null;
  max30102_status: string | null;
  ad8232_status: string | null;
  ds18b20_status: string | null;
  last_seen_at: string | null;
  created_at: string;
  /** Extra (not in the frontend type): patient the device is currently measuring. */
  active_patient_id: string | null;
}

/** Realtime sensor event payload (frontend SensorPacket + spec camelCase aliases). */
export interface SensorPacketPayload {
  device_id: string;
  patient_id: string | null;
  ts: string;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  heart_rate_valid: boolean;
  spo2_valid: boolean;
  temperature_valid: boolean;
  finger_present: boolean | null;
  lead_off_plus: boolean;
  lead_off_minus: boolean;
  simulated: boolean;
  // camelCase aliases (API contract in the project brief)
  deviceId: string;
  patientId: string | null;
  heartRate: number | null;
  temperatureC: number | null;
}

export interface EcgSample {
  t: number;
  value: number;
}

export interface EcgSamplesPayload {
  device_id: string;
  patient_id: string | null;
  samples: EcgSample[];
  sample_rate: number;
  sequence: number;
  lead_off: boolean;
  lead_off_plus: boolean;
  lead_off_minus: boolean;
  simulated: boolean;
  // camelCase aliases
  deviceId: string;
  patientId: string | null;
  sampleRate: number;
  leadOff: boolean;
}

export type WsEventName =
  | 'sensor_update'
  | 'ecg_samples'
  | 'device_status'
  | 'ambulance_patient'
  | 'transfer_status_update'
  | 'queue_update'
  | 'notification'
  | 'alert_created'
  | 'alert_updated'
  | 'referral_created'
  | 'referral_updated';

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  organization: string | null;
}
