export type Gender = 'Male' | 'Female' | 'Other';
export type QueueStatus = 'waiting' | 'attending' | 'completed' | 'cancelled';
export type QueuePriority = 'normal' | 'priority';
export type ArrivalStatus = 'incoming' | 'acknowledged' | 'arrived';
export type TransferStatus = 'assigned' | 'accepted' | 'picked_up' | 'on_the_way' | 'arrived' | 'completed';
export type Role = 'clinic' | 'ambulance' | 'hospital' | 'admin' | 'doctor';
export type ReadingSource = 'device' | 'manual' | 'demonstration';
export type ConnectionState = 'connected' | 'connecting' | 'disconnected';
export type SensorState = 'ok' | 'warning' | 'error' | 'unknown';

export const TRANSFER_STATUSES: TransferStatus[] = ['assigned', 'accepted', 'picked_up', 'on_the_way', 'arrived', 'completed'];
export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  assigned: 'Assigned',
  accepted: 'Accepted',
  picked_up: 'Patient Picked Up',
  on_the_way: 'On the Way',
  arrived: 'Arrived at Hospital',
  completed: 'Completed',
};

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  organization: string | null;
}

export interface ManagedUser extends AuthUser {
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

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

export interface PatientInput {
  name: string;
  age: number | null;
  gender: string | null;
  contact_number: string | null;
  address: string | null;
  emergency_contact: string | null;
  medical_notes: string | null;
  assigned_clinic: string | null;
}

export interface VitalReading {
  id: string;
  patient_id: string | null;
  device_id?: string | null;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  heart_rate_valid?: boolean;
  spo2_valid?: boolean;
  temperature_valid?: boolean;
  source: ReadingSource;
  duration_seconds: number | null;
  created_at: string;
  patient?: Pick<Patient, 'name' | 'patient_code'> | null;
}

export interface VitalReadingInput {
  patient_id: string;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  source: ReadingSource;
  duration_seconds?: number | null;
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

export interface QueueTokenInput {
  token_number?: number | null;
  patient_id: string | null;
  patient_name: string | null;
  priority?: QueuePriority;
}

export interface QueueStats {
  waiting: number;
  attending: number;
  completed_today: number;
  cancelled_today: number;
  total_today: number;
}

export interface AmbulanceTransfer {
  id: string;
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
  arrival_status: ArrivalStatus;
  transfer_status: TransferStatus;
  heart_rate: number | null;
  spo2: number | null;
  temperature: number | null;
  ecg_available: boolean;
  emergency_notes: string | null;
  additional_info: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface TransferInput {
  patient_id: string;
  receiving_hospital: string;
  ambulance_id: string | null;
  eta_minutes: number | null;
  emergency_notes: string | null;
  additional_info: string | null;
}

export interface Lookups {
  hospitals: string[];
  ambulances: string[];
  clinics: string[];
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
  active_patient_id?: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface SensorPacket {
  device_id: string;
  patient_id?: string | null;
  ts?: string | number;
  heart_rate?: number | null;
  spo2?: number | null;
  temperature?: number | null;
  lead_off_plus?: boolean;
  lead_off_minus?: boolean;
  simulated?: boolean;
}

export interface EcgSample {
  t: number;
  value: number;
}

export interface StoredEcgBatch {
  samples: number[];
  sample_rate?: number;
  captured_at?: string;
  simulated?: boolean;
}

export interface AppNotification {
  id: string;
  ts: string;
  kind: string;
  title: string;
  message: string;
  audience: Role[];
  organization: string | null;
  transfer_id: string | null;
}

export interface TransferStatusUpdate {
  id: string;
  transfer_id: string | null;
  patient_name: string;
  transfer_status: TransferStatus;
  arrival_status: ArrivalStatus;
  transfer: AmbulanceTransfer;
}

export interface ActivityEntry {
  id: number;
  ts: string;
  username: string | null;
  action: string;
  detail: string | null;
}

export interface AdminOverview {
  clinics: number;
  hospitals: number;
  ambulance_accounts: number;
  users_total: number;
  users_active: number;
  patients: number;
  devices_registered: number;
  devices_active: number;
  transfers_total: number;
  transfers_active: number;
  websocket_clients: number;
}

export interface WsEventMap {
  sensor_update: SensorPacket;
  ecg_samples: { device_id: string; patient_id?: string | null; samples: EcgSample[]; simulated?: boolean };
  device_status: Partial<DeviceInfo> & { device_id: string };
  ambulance_patient: AmbulanceTransfer;
  transfer_status_update: TransferStatusUpdate;
  queue_update: { action: string; token?: QueueToken };
  notification: AppNotification;
  alert_created: Alert;
  alert_updated: Alert;
  referral_created: Referral;
  referral_updated: Referral;
}

export interface Alert {
  id: string;
  patient_id: string;
  patient?: { name: string; patient_code: string } | null;
  metric: 'heart_rate' | 'spo2' | 'temperature';
  value: number;
  message: string;
  severity: 'warning' | 'critical';
  status: 'open' | 'acknowledged' | 'resolved';
  simulated: number;
  recorded_at: string;
}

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
  status: 'sent' | 'received' | 'completed' | 'cancelled';
  created_at: string;
}

export interface Consultation {
  id: string;
  patient_id: string;
  queue_token_id: string | null;
  symptoms: string | null;
  observations: string | null;
  diagnosis: string | null;
  treatment: string | null;
  status: 'consulting' | 'completed';
  created_at: string;
}

export type DoctorPatient = Patient & { assigned: boolean; waiting: boolean; urgent: boolean };

export interface DoctorOverview {
  assigned: number;
  waiting: number;
  urgent: number;
  completed_consultations: number;
}

export type WsEventType = keyof WsEventMap;

/** "R001"-style token label shown to patients and staff. */
export const tokenLabel = (n: number): string => `R${String(n).padStart(3, '0')}`;
