import { db } from '../database/db';
import type { AuthUser } from '../types';

/**
 * A doctor may see a patient who is assigned to them, or who has a non-cancelled referral
 * addressed to their hospital. Other roles keep the access the route permissions already give them.
 */
export function canAccessPatient(user: AuthUser, patientIdOrCode: string | null | undefined): boolean {
  if (user.role !== 'doctor') return user.role !== 'ambulance';
  if (!patientIdOrCode) return false;
  return !!db
    .prepare(
      `SELECT 1 AS x FROM patients p WHERE (p.id = ? OR p.patient_code = ?) AND (
         EXISTS (SELECT 1 FROM doctor_assignments a WHERE a.patient_id = p.id AND a.doctor_id = ?)
         OR EXISTS (SELECT 1 FROM referrals r WHERE r.patient_id = p.id AND r.to_hospital = ? AND r.status <> 'cancelled'))`,
    )
    .get(patientIdOrCode, patientIdOrCode, user.id, user.organization);
}
