import { Router } from 'express';
import * as authCtl from '../controllers/auth';
import * as care from '../controllers/care';
import * as core from '../controllers/core';
import * as device from '../controllers/device';
import * as doc from '../controllers/doctor';
import * as qa from '../controllers/queueAmbulance';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireDeviceKey, snakeCaseBody, validateBody } from '../middleware/common';
import {
  activePatientSchema,
  ambulanceCreateSchema,
  ambulanceStatusSchema,
  callNextSchema,
  deviceButtonSchema,
  ecgSchema,
  loginSchema,
  patientCreateSchema,
  queueCreateSchema,
  queuePatchSchema,
  queuePrioritySchema,
  queueStatusSchema,
  readingCreateSchema,
  telemetrySchema,
  userCreateSchema,
  userPatchSchema,
} from '../types/schemas';

/**
 * Two route styles are served on purpose:
 *  - the contract from the project brief (/api/queue PATCH, /api/ambulance/incoming, /api/patients/:id/history ...)
 *  - the paths the frontend's src/services/api.ts calls (/api/queue/:id/status, /api/ambulance, /api/devices ...)
 *
 * Access control (enforced here on the server, not just by hiding menu items):
 *  - ESP32 endpoints (/device/telemetry, /device/ecg, /device/button): optional x-api-key, no user login
 *  - everything else needs a login token; the role lists below say who may call what
 *    clinic = Rural Clinic Staff, ambulance = Ambulance Staff, hospital = Hospital Staff, admin = System Administrator
 */
export const router = Router();

router.get('/health', core.health);

/* Authentication */
router.post('/auth/login', validateBody(loginSchema), authCtl.authLogin);
router.get('/auth/me', requireAuth, authCtl.authMe);
router.get('/lookups', requireAuth, authCtl.lookups);

/* ESP32 -> backend (unchanged protocol; device key instead of a user login) */
router.post('/device/telemetry', requireDeviceKey, validateBody(telemetrySchema), device.deviceTelemetry);
router.post('/device/ecg', requireDeviceKey, validateBody(ecgSchema), device.deviceEcg);
router.post('/device/button', requireDeviceKey, validateBody(deviceButtonSchema), device.deviceButton);

router.post('/device/telemetry/batch', requireDeviceKey, validateBody(care.batchSchema), care.telemetryBatch);

/* Emergency alerts */
router.get('/alerts', ...requireRole('clinic', 'doctor', 'admin'), care.alertsList);
router.get('/alerts/:id', ...requireRole('clinic', 'doctor', 'admin'), care.alertGet);
router.post('/alerts/:id/acknowledge', ...requireRole('clinic', 'doctor', 'admin'), care.alertAcknowledge);
router.post('/alerts/:id/resolve', ...requireRole('clinic', 'doctor', 'admin'), care.alertResolve);

/* Doctor */
router.get('/doctor/overview', ...requireRole('doctor'), doc.doctorOverview);
router.get('/doctor/patients', ...requireRole('doctor'), doc.doctorPatients);
router.get('/doctors', ...requireRole('hospital', 'admin'), doc.doctorsList);
router.post('/assignments', ...requireRole('hospital', 'admin'), snakeCaseBody, validateBody(doc.assignmentSchema), doc.assignmentCreate);
router.delete('/assignments/:patientId/:doctorId', ...requireRole('hospital', 'admin'), doc.assignmentDelete);
router.get('/patients/:id/consultations', ...requireRole('doctor', 'admin'), doc.patientGuard, doc.consultationsList);
router.post('/consultations', ...requireRole('doctor'), snakeCaseBody, validateBody(doc.consultationSchema), doc.consultationCreate);
router.patch('/consultations/:id', ...requireRole('doctor'), validateBody(doc.consultationPatchSchema), doc.consultationUpdate);
router.get('/patients/:id/referrals', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), doc.patientGuard, doc.patientReferrals);
router.post('/referrals/verify', ...requireRole('hospital', 'doctor', 'admin'), validateBody(doc.verifySchema), doc.referralVerify);

/* Digital referrals */
router.post('/referrals', ...requireRole('clinic', 'admin'), snakeCaseBody, validateBody(care.referralCreateSchema), care.referralCreate);
router.get('/referrals', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), care.referralList);
router.get('/referrals/:id', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), care.referralGet);
router.get('/referrals/:id/qr', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), care.referralQr);
router.patch('/referrals/:id/status', ...requireRole('hospital', 'doctor', 'admin'), validateBody(care.referralStatusSchema), care.referralSetStatus);
router.post('/referrals/:id/token', ...requireRole('hospital', 'admin'), care.referralIssueToken);

/* Ambulance assignment + ETA */
router.patch(
  '/ambulance/incoming/:id/assignment',
  ...requireRole('clinic', 'ambulance', 'hospital', 'admin'),
  snakeCaseBody,
  validateBody(care.assignmentSchema),
  care.transferAssignment,
);

/* Frontend -> device information */
router.get('/device/status', ...requireRole('clinic', 'admin'), device.deviceStatus);
router.get('/devices', ...requireRole('clinic', 'admin'), device.devicesList);
router.put('/device/active-patient', ...requireRole('clinic', 'admin'), validateBody(activePatientSchema), device.deviceActivePatient);

/* Patients */
router.get('/patients', ...requireRole('clinic', 'hospital', 'admin'), core.patientsList);
router.post('/patients', ...requireRole('clinic', 'admin'), snakeCaseBody, validateBody(patientCreateSchema), core.patientsCreate);
router.get('/patients/next-code', ...requireRole('clinic', 'admin'), core.patientsNextCode);
router.get('/patients/:id', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), doc.patientGuard, core.patientsGet);
router.get('/patients/:id/history', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), doc.patientGuard, core.patientsHistory);
router.get('/patients/:id/readings', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), doc.patientGuard, core.patientsHistory);
router.get('/patients/:id/ecg', ...requireRole('clinic', 'hospital', 'doctor', 'admin'), doc.patientGuard, core.patientsEcg);

/* Readings (manual entry + recent list) */
router.get('/readings', ...requireRole('clinic', 'hospital', 'admin'), core.readingsRecent);
router.post('/readings', ...requireRole('clinic', 'admin'), snakeCaseBody, validateBody(readingCreateSchema), core.readingsCreate);

/* Queue (hospital) */
router.get('/queue', ...requireRole('hospital', 'doctor', 'admin'), qa.queueList);
router.get('/queue/stats', ...requireRole('hospital', 'doctor', 'admin'), qa.queueStats);
router.get('/queue/next-token', ...requireRole('hospital', 'admin'), qa.queueNextToken);
router.post('/queue', ...requireRole('hospital', 'admin'), snakeCaseBody, validateBody(queueCreateSchema), qa.queueCreate);
router.post('/queue/next', ...requireRole('hospital', 'doctor', 'admin'), snakeCaseBody, validateBody(callNextSchema), doc.doctorQueueGuard, qa.queueCallNext);
router.patch('/queue/:id', ...requireRole('hospital', 'admin'), validateBody(queuePatchSchema), qa.queuePatch);
router.put('/queue/:id/status', ...requireRole('hospital', 'doctor', 'admin'), validateBody(queueStatusSchema), doc.doctorQueueGuard, qa.queueSetStatus);
router.put('/queue/:id/priority', ...requireRole('hospital', 'admin'), validateBody(queuePrioritySchema), qa.queueSetPriority);

/* Transfers / ambulance. Lists are filtered per organisation inside the service. */
router.get(['/ambulance', '/ambulance/incoming'], ...requireRole('clinic', 'ambulance', 'hospital', 'admin'), qa.ambulanceList);
router.get('/ambulance/incoming/:id', ...requireRole('clinic', 'ambulance', 'hospital', 'admin'), qa.ambulanceGet);
router.post(
  ['/ambulance', '/ambulance/incoming'],
  ...requireRole('clinic', 'hospital', 'admin'),
  snakeCaseBody,
  validateBody(ambulanceCreateSchema),
  qa.ambulanceCreate,
);
router.patch('/ambulance/incoming/:id', ...requireRole('ambulance', 'hospital', 'admin'), validateBody(ambulanceStatusSchema), qa.ambulanceSetStatus);
router.put('/ambulance/:id/status', ...requireRole('ambulance', 'hospital', 'admin'), validateBody(ambulanceStatusSchema), qa.ambulanceSetStatus);

/* Administration */
router.get('/admin/overview', ...requireRole('admin'), authCtl.adminOverview);
router.get('/admin/users', ...requireRole('admin'), authCtl.adminUsers);
router.post('/admin/users', ...requireRole('admin'), validateBody(userCreateSchema), authCtl.adminCreateUser);
router.patch('/admin/users/:id', ...requireRole('admin'), validateBody(userPatchSchema), authCtl.adminUpdateUser);
router.get('/admin/logs', ...requireRole('admin'), authCtl.adminLogs);
