import { randomUUID } from 'crypto';
import { db, nowIso } from '../database/db';
import { HttpError } from '../middleware/errorHandler';
import type { Patient } from '../types';

export interface PatientInput {
  name: string;
  age: number | null;
  gender: string | null;
  contact_number: string | null;
  address: string | null;
  emergency_contact: string | null;
  medical_notes: string | null;
  assigned_clinic: string | null;
  patient_code: string | null;
}

export function nextPatientCode(): string {
  const row = db
    .prepare(
      `SELECT COALESCE(MAX(CAST(SUBSTR(patient_code, 4) AS INTEGER)), 0) AS n
       FROM patients WHERE patient_code LIKE 'RC-%'`,
    )
    .get() as { n: number };
  return `RC-${String(row.n + 1).padStart(4, '0')}`;
}

const createTx = db.transaction((input: PatientInput): Patient => {
  const code = input.patient_code ?? nextPatientCode();
  const clash = db.prepare('SELECT 1 FROM patients WHERE patient_code = ?').get(code);
  if (clash) throw new HttpError(409, `patient_code ${code} already exists`);

  const patient: Patient = {
    id: randomUUID(),
    patient_code: code,
    name: input.name,
    age: input.age,
    gender: input.gender,
    contact_number: input.contact_number,
    address: input.address,
    emergency_contact: input.emergency_contact,
    medical_notes: input.medical_notes,
    assigned_clinic: input.assigned_clinic,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO patients (id, patient_code, name, age, gender, contact_number, address,
                           emergency_contact, medical_notes, assigned_clinic, created_at)
     VALUES (@id, @patient_code, @name, @age, @gender, @contact_number, @address,
             @emergency_contact, @medical_notes, @assigned_clinic, @created_at)`,
  ).run(patient);
  return patient;
});

export function createPatient(input: PatientInput): Patient {
  return createTx(input);
}

export function listPatients(search?: string, limit = 500): Patient[] {
  if (search && search.trim()) {
    const like = `%${search.trim()}%`;
    return db
      .prepare(
        `SELECT * FROM patients WHERE name LIKE ? OR patient_code LIKE ?
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(like, like, limit) as Patient[];
  }
  return db.prepare('SELECT * FROM patients ORDER BY created_at DESC LIMIT ?').all(limit) as Patient[];
}

/** Looks a patient up by internal id or by patient code (RC-0001 / P001). */
export function findPatient(idOrCode: string): Patient | null {
  const row = db.prepare('SELECT * FROM patients WHERE id = ? OR patient_code = ?').get(idOrCode, idOrCode);
  return (row as Patient | undefined) ?? null;
}

export function requirePatient(idOrCode: string): Patient {
  const patient = findPatient(idOrCode);
  if (!patient) throw new HttpError(404, `Patient "${idOrCode}" not found`);
  return patient;
}
