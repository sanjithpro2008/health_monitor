import { API_BASE_URL } from '@/config';
import { getToken, notifyUnauthorized } from '@/services/session';
import type {
  ActivityEntry,
  AdminOverview,
  AmbulanceTransfer,
  ArrivalStatus,
  AuthUser,
  DeviceInfo,
  Lookups,
  ManagedUser,
  Patient,
  PatientInput,
  QueuePriority,
  QueueStats,
  QueueStatus,
  QueueToken,
  QueueTokenInput,
  Role,
  StoredEcgBatch,
  TransferInput,
  TransferStatus,
  VitalReading,
  VitalReadingInput,
} from '@/types';

/* ------------------------------------------------------------------ */
/* REST helper: JSON, bearer token, readable errors                    */
/* ------------------------------------------------------------------ */

export async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new Error('Cannot reach the backend. Check that it is running and VITE_API_BASE_URL is correct.');
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`.trim();
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      /* keep the status text */
    }
    // A 401 on a normal call means the token expired or the account was deactivated.
    if (res.status === 401 && token && !path.startsWith('/api/auth/login')) notifyUnauthorized();
    throw new Error(message);
  }
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export const login = (username: string, password: string) =>
  rest<{ token: string; user: AuthUser }>('/api/auth/login', { method: 'POST', ...json({ username, password }) });

export const fetchMe = () => rest<{ user: AuthUser }>('/api/auth/me');

export const getLookups = () => rest<Lookups>('/api/lookups');

/* ------------------------------------------------------------------ */
/* Patients                                                            */
/* ------------------------------------------------------------------ */

export async function nextPatientCode(): Promise<string> {
  return rest<string>('/api/patients/next-code');
}

export const registerPatient = (input: PatientInput) =>
  rest<Patient>('/api/patients', { method: 'POST', ...json(input) });

export async function listPatients(search?: string): Promise<Patient[]> {
  const q = search ? `?search=${encodeURIComponent(search)}` : '';
  return rest<Patient[]>(`/api/patients${q}`);
}

export const getPatient = (id: string) => rest<Patient>(`/api/patients/${encodeURIComponent(id)}`);

/* ------------------------------------------------------------------ */
/* Vitals / history / ECG                                              */
/* ------------------------------------------------------------------ */

export const saveVitalReading = (input: VitalReadingInput) =>
  rest<VitalReading>('/api/readings', { method: 'POST', ...json(input) });

export const listPatientReadings = (patientId: string) =>
  rest<VitalReading[]>(`/api/patients/${encodeURIComponent(patientId)}/history`);

export const listRecentReadings = (limit = 8) => rest<VitalReading[]>(`/api/readings?limit=${limit}`);

export const listPatientEcg = (patientId: string, limit = 5) =>
  rest<StoredEcgBatch[]>(`/api/patients/${encodeURIComponent(patientId)}/ecg?limit=${limit}`);

/* ------------------------------------------------------------------ */
/* Queue                                                               */
/* ------------------------------------------------------------------ */

export const nextTokenNumber = () => rest<number>('/api/queue/next-token');

export const createQueueToken = (input: QueueTokenInput) =>
  rest<QueueToken>('/api/queue', { method: 'POST', ...json(input) });

/** Waiting + attending tokens. */
export const listQueue = () => rest<QueueToken[]>('/api/queue');

/** Every token created today, any status. */
export const listQueueToday = () => rest<QueueToken[]>('/api/queue?scope=today');

export const updateQueueStatus = (id: string, status: QueueStatus) =>
  rest<QueueToken>(`/api/queue/${id}/status`, { method: 'PUT', ...json({ status }) });

export const setQueuePriority = (id: string, priority: QueuePriority) =>
  rest<QueueToken>(`/api/queue/${id}/priority`, { method: 'PUT', ...json({ priority }) });

/** Completes the patient being served (if any) and calls the next eligible waiting patient. */
export const callNextToken = () =>
  rest<{ called: QueueToken | null; completed: QueueToken[]; message: string }>('/api/queue/next', {
    method: 'POST',
    ...json({ complete_current: true }),
  });

export const listQueueStats = () => rest<QueueStats>('/api/queue/stats');

/* ------------------------------------------------------------------ */
/* Transfers (clinic -> ambulance -> hospital)                         */
/* ------------------------------------------------------------------ */

export const listAmbulanceTransfers = () => rest<AmbulanceTransfer[]>('/api/ambulance/incoming');

export const getTransfer = (id: string) => rest<AmbulanceTransfer>(`/api/ambulance/incoming/${encodeURIComponent(id)}`);

export const createTransfer = (input: TransferInput) =>
  rest<AmbulanceTransfer>('/api/ambulance/incoming', { method: 'POST', ...json(input) });

/** Ambulance crew: next step of Assigned -> Accepted -> Picked Up -> On the Way -> Arrived -> Completed. */
export const updateTransferStatus = (id: string, transfer_status: TransferStatus) =>
  rest<AmbulanceTransfer>(`/api/ambulance/incoming/${id}`, { method: 'PATCH', ...json({ transfer_status }) });

/** Hospital staff: acknowledge the incoming patient or confirm arrival. */
export const updateArrivalStatus = (id: string, arrival_status: ArrivalStatus) =>
  rest<AmbulanceTransfer>(`/api/ambulance/incoming/${id}`, { method: 'PATCH', ...json({ arrival_status }) });

/* ------------------------------------------------------------------ */
/* Devices                                                             */
/* ------------------------------------------------------------------ */

export const listDevices = () => rest<DeviceInfo[]>('/api/devices');

/** Tells the backend which patient the ESP32 readings belong to. */
export const setActivePatient = (deviceId: string, patientId: string | null) =>
  rest<DeviceInfo>('/api/device/active-patient', { method: 'PUT', ...json({ deviceId, patientId }) });

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

export const adminOverview = () => rest<AdminOverview>('/api/admin/overview');
export const adminListUsers = () => rest<ManagedUser[]>('/api/admin/users');
export const adminCreateUser = (input: {
  username: string;
  password: string;
  full_name: string;
  role: Role;
  organization: string | null;
}) => rest<ManagedUser>('/api/admin/users', { method: 'POST', ...json(input) });
export const adminUpdateUser = (
  id: string,
  patch: Partial<{ full_name: string; role: Role; organization: string | null; is_active: boolean; password: string }>,
) => rest<ManagedUser>(`/api/admin/users/${id}`, { method: 'PATCH', ...json(patch) });
export const adminLogs = (limit = 100) => rest<ActivityEntry[]>(`/api/admin/logs?limit=${limit}`);
