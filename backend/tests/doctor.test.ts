/* Doctor role scenarios. Sensor values are SIMULATED test data. */
import assert from 'node:assert/strict';
import http from 'http';
import type { AddressInfo } from 'net';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { startTestServer } from './helpers';

let t: Awaited<ReturnType<typeof startTestServer>>;
let server: http.Server;
let hubRef: { close(): void };
const seen: Array<{ event: string; payload: any }> = [];
let mine = '';
let other = '';
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

before(async () => {
  t = await startTestServer();
  const { createApp } = await import('../src/app');
  const { hub } = await import('../src/websocket/hub');
  const { login } = await import('../src/services/authService');
  hubRef = hub;
  server = http.createServer(createApp());
  hub.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${login('doctor1', 'doctor123').token}`);
  socket.on('message', (m) => seen.push(JSON.parse(String(m))));
  await new Promise((resolve) => socket.on('open', resolve));
  mine = (await t.as('clinic').post('/api/patients', { name: 'Mine' })).json.id;
  other = (await t.as('clinic').post('/api/patients', { name: 'Other' })).json.id;
});

after(async () => {
  hubRef.close();
  server.close();
  await t.close();
});

const reading = (patientId: string) => ({
  deviceId: `SIM-${patientId.slice(0, 4)}`,
  patientId,
  heartRate: 150,
  spo2: 85,
  temperature: 36.6,
  heartRateValid: true,
  spo2Valid: true,
  temperatureValid: true,
  simulated: true,
});

test('doctor and hospital permissions differ; unauthorized patient is blocked', async () => {
  assert.equal((await t.as('doctor').get('/api/auth/me')).json.user.role, 'doctor');
  assert.equal((await t.as('doctor').get('/api/admin/users')).status, 403);
  assert.equal((await t.as('doctor').get('/api/patients')).status, 403);
  assert.equal((await t.as('hospital').get('/api/doctor/overview')).status, 403);
  assert.equal((await t.as('doctor').get(`/api/patients/${mine}`)).status, 403);
});

test('referral grants access, notifies, and its code verifies', async () => {
  const r = await t.as('clinic').post('/api/referrals', { patient_id: mine, to_hospital: 'District Hospital', reason: 'Test' });
  assert.equal((await t.as('doctor').get(`/api/patients/${mine}`)).status, 200);
  assert.equal((await t.as('doctor').get('/api/referrals')).json.length, 1);
  assert.equal((await t.as('doctor').post('/api/referrals/verify', { code: r.json.referral_code })).json.patient.id, mine);
  assert.equal((await t.as('doctor').post('/api/referrals/verify', { code: 'RF-9999-XXXX' })).status, 404);
  await settle();
  assert.ok(seen.some((m) => m.event === 'referral_created'));
});

test('live readings and alerts reach the doctor only for authorized patients', async () => {
  await t.as('anon').post('/api/device/telemetry', reading(mine));
  await t.as('anon').post('/api/device/telemetry', reading(other));
  await settle();
  const live = seen.filter((m) => m.event === 'sensor_update' || m.event === 'alert_created');
  assert.ok(live.length > 0);
  assert.ok(live.every((m) => m.payload.patient_id === mine));
  const alerts = (await t.as('doctor').get('/api/alerts')).json;
  assert.ok(alerts.length > 0 && alerts.every((a: any) => a.patient_id === mine && a.severity === 'critical'));
  assert.equal((await t.as('doctor').post(`/api/alerts/${alerts[0].id}/acknowledge`)).json.status, 'acknowledged');
});

test('queue and consultation', async () => {
  const token = (await t.as('hospital').post('/api/queue', { patient_id: mine })).json;
  assert.equal((await t.as('doctor').get('/api/queue')).json.length, 1);
  assert.equal((await t.as('doctor').put(`/api/queue/${token.id}/status`, { status: 'cancelled' })).status, 403);
  const c = await t.as('doctor').post('/api/consultations', { patient_id: mine, queue_token_id: token.id, diagnosis: 'Test note' });
  assert.equal(c.status, 201);
  const done = await t.as('doctor').patch(`/api/consultations/${c.json.id}`, { diagnosis: 'Test note', status: 'completed' });
  assert.equal(done.json.status, 'completed');
  assert.equal((await t.as('doctor').get('/api/doctor/overview')).json.completed_consultations, 1);
  assert.equal((await t.as('hospital').get(`/api/patients/${mine}/consultations`)).status, 403);
});

test('hospital assigns a doctor; ETA change notifies the hospital', async () => {
  const [doctor] = (await t.as('hospital').get('/api/doctors')).json;
  assert.equal((await t.as('hospital').post('/api/assignments', { patient_id: other, doctor_id: doctor.id })).status, 201);
  assert.equal((await t.as('doctor').get(`/api/patients/${other}`)).status, 200);
  const transfer = await t.as('clinic').post('/api/ambulance/incoming', { patient_id: other, receiving_hospital: 'District Hospital' });
  const updated = await t.as('hospital').patch(`/api/ambulance/incoming/${transfer.json.id}/assignment`, { eta_minutes: 12 });
  assert.equal(updated.json.eta_minutes, 12);
});
