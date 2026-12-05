/* The eight end-to-end scenarios. All sensor values here are SIMULATED software test data. */
import assert from 'node:assert/strict';
import http from 'http';
import type { AddressInfo } from 'net';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { startTestServer } from './helpers';

let t: Awaited<ReturnType<typeof startTestServer>>;
let server: http.Server;
let hubRef: { close(): void };
const seen: Record<string, string[]> = { clinic: [], hospital: [] };
let patientId = '';
let referralCode = '';
let tokenId = '';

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
  for (const [role, user, pass] of [['clinic', 'clinic1', 'clinic123'], ['hospital', 'hospital1', 'hospital123']]) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${login(user, pass).token}`);
    socket.on('message', (m) => seen[role].push(JSON.parse(String(m)).event));
    await new Promise((resolve) => socket.on('open', resolve));
  }
});

after(async () => {
  hubRef.close();
  server.close();
  await t.close();
});

const telemetry = (extra: Record<string, unknown>) => ({
  deviceId: 'SIM-01',
  patientId,
  heartRate: 76,
  spo2: 98,
  temperature: 36.7,
  heartRateValid: true,
  spo2Valid: true,
  temperatureValid: true,
  simulated: true,
  ...extra,
});

test('1. register a patient and retrieve history', async () => {
  const created = await t.as('clinic').post('/api/patients', { name: 'Test Patient', age: 54, gender: 'Female', medical_notes: 'Hypertension' });
  assert.equal(created.status, 201);
  patientId = created.json.id;
  assert.equal((await t.as('clinic').get(`/api/patients/${patientId}`)).json.medical_notes, 'Hypertension');
  assert.deepEqual((await t.as('clinic').get(`/api/patients/${patientId}/history`)).json, []);
});

test('2. simulated readings reach the dashboard', async () => {
  const res = await t.as('anon').post('/api/device/telemetry', telemetry({ clientReadingId: 'a-1' }));
  assert.equal(res.json.stored, true);
  await settle();
  assert.ok(seen.clinic.includes('sensor_update'));
  assert.ok(!seen.hospital.includes('sensor_update'));
});

test('3. abnormal readings raise one alert', async () => {
  await t.as('anon').post('/api/device/telemetry', telemetry({ heartRate: 150, spo2: 85 }));
  await t.as('anon').post('/api/device/telemetry', telemetry({ heartRate: 151, spo2: 84 }));
  const alerts = (await t.as('clinic').get('/api/alerts?status=open')).json;
  assert.equal(alerts.length, 2);
  assert.equal((await t.as('clinic').post(`/api/alerts/${alerts[0].id}/acknowledge`)).json.status, 'acknowledged');
  await settle();
  assert.ok(seen.clinic.includes('alert_created'));
  assert.ok(!seen.hospital.includes('alert_created'));
});

test('4. create a referral and its QR code', async () => {
  const res = await t.as('clinic').post('/api/referrals', { patient_id: patientId, to_hospital: 'District Hospital', reason: 'Chest pain', urgency: 'urgent' });
  assert.equal(res.status, 201);
  referralCode = res.json.referral_code;
  const qr = await t.as('clinic').get(`/api/referrals/${referralCode}/qr`);
  assert.match(qr.json.qr_data_url, /^data:image\/png;base64,/);
  await settle();
  assert.ok(seen.hospital.includes('referral_created'));
});

test('5. request, assign and progress an ambulance', async () => {
  const created = await t.as('clinic').post('/api/ambulance/incoming', { patient_id: patientId, receiving_hospital: 'District Hospital' });
  const url = `/api/ambulance/incoming/${created.json.id}`;
  assert.equal((await t.as('clinic').patch(`${url}/assignment`, { ambulance_id: 'AMB-01', eta_minutes: 25 })).json.eta_minutes, 25);
  assert.equal((await t.as('ambulance').patch(`${url}/assignment`, { eta_minutes: 18 })).json.eta_minutes, 18);
  for (const transfer_status of ['accepted', 'picked_up', 'on_the_way', 'arrived', 'completed']) {
    assert.equal((await t.as('ambulance').patch(url, { transfer_status })).status, 200);
  }
  await settle();
  assert.ok(seen.hospital.includes('transfer_status_update'));
});

test('6. hospital retrieves the referral and issues one token', async () => {
  assert.equal((await t.as('hospital').get(`/api/referrals/${referralCode}`)).status, 200);
  const first = await t.as('hospital').post(`/api/referrals/${referralCode}/token`);
  assert.equal(first.status, 201);
  tokenId = first.json.token.id;
  assert.equal((await t.as('hospital').post(`/api/referrals/${referralCode}/token`)).json.token.id, tokenId);
  await settle();
  assert.ok(seen.hospital.includes('queue_update'));
});

test('7. consultation status moves to completed', async () => {
  for (const status of ['attending', 'completed']) {
    assert.equal((await t.as('hospital').put(`/api/queue/${tokenId}/status`, { status })).json.status, status);
  }
});

test('8. offline readings synchronise without duplicates', async () => {
  const batch = {
    deviceId: 'SIM-01',
    readings: [3, 2, 1].map((minutes) => ({
      ...telemetry({ clientReadingId: `off-${minutes}`, timestamp: new Date(Date.now() - minutes * 60_000).toISOString() }),
      deviceId: undefined,
    })),
  };
  assert.equal((await t.as('anon').post('/api/device/telemetry/batch', batch)).json.stored, 3);
  const again = (await t.as('anon').post('/api/device/telemetry/batch', batch)).json;
  assert.equal(again.stored, 0);
  assert.equal(again.duplicates, 3);
});
