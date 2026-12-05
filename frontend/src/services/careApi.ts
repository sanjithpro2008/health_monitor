/* Alerts, referrals, QR, ambulance assignment/ETA and doctor endpoints. Transfers themselves stay in api.ts. */
import { rest } from '@/services/api';
import type { Alert, AmbulanceTransfer, Consultation, DoctorOverview, DoctorPatient, Patient, Referral } from '@/types';

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const id = encodeURIComponent;

/* Alerts */
export const listAlerts = (patientId?: string) => rest<Alert[]>(`/api/alerts${patientId ? `?patient_id=${id(patientId)}` : ''}`);
export const getAlert = (alertId: string) => rest<Alert>(`/api/alerts/${id(alertId)}`);
export const acknowledgeAlert = (alertId: string) => rest<Alert>(`/api/alerts/${id(alertId)}/acknowledge`, send('POST'));
export const resolveAlert = (alertId: string) => rest<Alert>(`/api/alerts/${id(alertId)}/resolve`, send('POST'));

/* Referrals + QR */
export const createReferral = (input: { patient_id: string; to_hospital: string; reason: string; urgency: Referral['urgency'] }) =>
  rest<Referral>('/api/referrals', send('POST', input));
export const listReferrals = () => rest<Referral[]>('/api/referrals');
export const getReferral = (ref: string) => rest<Referral>(`/api/referrals/${id(ref)}`);
export const listPatientReferrals = (patientId: string) => rest<Referral[]>(`/api/patients/${id(patientId)}/referrals`);
export const updateReferralStatus = (ref: string, status: 'received' | 'completed' | 'cancelled') =>
  rest<Referral>(`/api/referrals/${id(ref)}/status`, send('PATCH', { status }));
export const getReferralQr = (ref: string) => rest<{ referral_code: string; qr_data_url: string }>(`/api/referrals/${id(ref)}/qr`);
export const verifyReferralCode = (code: string) =>
  rest<{ referral: Referral; patient: Patient }>('/api/referrals/verify', send('POST', { code }));
export const issueReferralToken = (ref: string) =>
  rest<{ token: { token_number: number }; created: boolean }>(`/api/referrals/${id(ref)}/token`, send('POST'));

/* Ambulance assignment + ETA */
export const updateTransferAssignment = (transferId: string, change: { ambulance_id?: string; eta_minutes?: number }) =>
  rest<AmbulanceTransfer>(`/api/ambulance/incoming/${id(transferId)}/assignment`, send('PATCH', change));

/* Doctor */
export const doctorOverview = () => rest<DoctorOverview>('/api/doctor/overview');
export const doctorPatients = () => rest<DoctorPatient[]>('/api/doctor/patients');
export const listDoctors = () => rest<Array<{ id: string; full_name: string }>>('/api/doctors');
export const assignDoctor = (patientId: string, doctorId: string) =>
  rest<unknown>('/api/assignments', send('POST', { patient_id: patientId, doctor_id: doctorId }));
export const unassignDoctor = (patientId: string, doctorId: string) =>
  rest<unknown>(`/api/assignments/${id(patientId)}/${id(doctorId)}`, send('DELETE'));
export const listConsultations = (patientId: string) => rest<Consultation[]>(`/api/patients/${id(patientId)}/consultations`);

export type ConsultationNotes = Pick<Consultation, 'symptoms' | 'observations' | 'diagnosis' | 'treatment' | 'status'>;
export const createConsultation = (input: ConsultationNotes & { patient_id: string; queue_token_id: string | null }) =>
  rest<Consultation>('/api/consultations', send('POST', input));
export const updateConsultation = (consultationId: string, input: ConsultationNotes) =>
  rest<Consultation>(`/api/consultations/${id(consultationId)}`, send('PATCH', input));
