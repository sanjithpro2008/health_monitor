import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestServer } from './helpers';

const DEVICE = 'TEST-ESP32-01';

describe('RuralCare API', () => {
  let api: Awaited<ReturnType<typeof startTestServer>>;
  before(async () => {
    api = await startTestServer();
  });
  after(async () => {
    await api.close();
  });

  it('registers a patient with a custom code and validates input', async () => {
    const bad = await api.post('/api/patients', {});
    assert.equal(bad.status, 400);
    assert.match(bad.json.message, /name/);

    const ok = await api.post('/api/patients', { name: 'Asha Devi', age: 54, gender: 'Female', patient_code: 'P001' });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.patient_code, 'P001');

    const dup = await api.post('/api/patients', { name: 'Someone', patient_code: 'P001' });
    assert.equal(dup.status, 409);

    assert.equal((await api.get('/api/patients/next-code')).json, 'RC-0001');
    assert.equal((await api.get('/api/patients/P001')).json.name, 'Asha Devi');
    assert.equal((await api.get('/api/patients/NOPE')).status, 404);
  });

  it('stores valid telemetry and exposes it in the history', async () => {
    const res = await api.post('/api/device/telemetry', {
      deviceId: DEVICE,
      patientId: 'P001',
      heartRate: 72,
      spo2: 98,
      temperature: 36.6,
      heartRateValid: true,
      spo2Valid: true,
      temperatureValid: true,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.stored, true);
    assert.deepEqual(res.json.valid, { heartRate: true, spo2: true, temperature: true });

    const history = await api.get('/api/patients/P001/history');
    assert.equal(history.json.length, 1);
    assert.equal(history.json[0].heart_rate, 72);
    assert.equal(history.json[0].source, 'device');
  });

  it('never treats flagged-invalid or out-of-range values as measurements', async () => {
    const res = await api.post('/api/device/telemetry', {
      deviceId: DEVICE,
      patientId: 'P001',
      heartRate: 300,
      spo2: 97,
      temperature: 36.5,
      heartRateValid: true, // out of range -> must be rejected
      spo2Valid: false, // flagged invalid by the device
      temperatureValid: false,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.valid, { heartRate: false, spo2: false, temperature: false });
    assert.equal(res.json.stored, false);
    assert.ok(res.json.warnings.some((w: string) => w.includes('heartRate')));
  });

  it('warns (and does not store) for unregistered patients', async () => {
    const res = await api.post('/api/device/telemetry', {
      deviceId: DEVICE,
      patientId: 'GHOST',
      heartRate: 70,
      heartRateValid: true,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.stored, false);
    assert.match(res.json.warnings[0], /not registered/);
  });

  it('rejects malformed telemetry', async () => {
    const res = await api.post('/api/device/telemetry', { heartRate: 'abc' });
    assert.equal(res.status, 400);
  });

  it('accepts ECG batches, detects lead-off and stores only attached-electrode data', async () => {
    const samples = Array.from({ length: 50 }, (_, i) => 2048 + Math.round(200 * Math.sin(i / 4)));
    const ok = await api.post('/api/device/ecg', {
      deviceId: DEVICE, patientId: 'P001', sampleRate: 250, sequence: 1, leadOff: false, samples,
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.stored, true);

    const gap = await api.post('/api/device/ecg', {
      deviceId: DEVICE, patientId: 'P001', sampleRate: 250, sequence: 5, leadOff: true, samples,
    });
    assert.equal(gap.json.stored, false);
    assert.ok(gap.json.warnings.some((w: string) => w.includes('missed 3')));

    const bad = await api.post('/api/device/ecg', { deviceId: DEVICE, sequence: 2, samples: [5000] });
    assert.equal(bad.status, 400);

    const stored = await api.get('/api/patients/P001/ecg');
    assert.equal(stored.json.length, 1);
    assert.equal(stored.json[0].samples.length, 50);
  });

  it('reports the ESP32 connection and sensor status', async () => {
    const res = await api.get('/api/device/status');
    assert.equal(res.json.connected, true);
    assert.equal(res.json.devices[0].device_id, DEVICE);
    assert.equal((await api.get('/api/devices')).json.length, 1);
  });

  it('manages the hospital queue', async () => {
    const t1 = await api.post('/api/queue', { patient_id: 'P001' });
    assert.equal(t1.status, 201);
    assert.equal(t1.json.token_number, 1);
    assert.equal(t1.json.patient_name, 'Asha Devi');

    const t2 = await api.post('/api/queue', { patient_name: 'Walk-in', priority: 'normal' });
    assert.equal(t2.json.token_number, 2);
    assert.equal((await api.post('/api/queue', {})).status, 400);

    // staff (not the system) marks priority
    await api.put(`/api/queue/${t2.json.id}/priority`, { priority: 'priority' });
    const list = await api.get('/api/queue');
    assert.equal(list.json[0].token_number, 2);

    const next = await api.post('/api/queue/next', {});
    assert.equal(next.json.called.token_number, 2);
    assert.equal(next.json.called.status, 'attending');

    const patched = await api.patch(`/api/queue/${t1.json.id}`, { status: 'attending' });
    assert.ok(patched.json.called_at);
    const done = await api.put(`/api/queue/${t1.json.id}/status`, { status: 'completed' });
    assert.ok(done.json.completed_at);
    assert.equal((await api.put(`/api/queue/${t1.json.id}/status`, { status: 'bogus' })).status, 400);

    const stats = await api.get('/api/queue/stats');
    assert.equal(stats.json.completed_today, 1);
    assert.equal((await api.get('/api/queue/next-token')).json, 3);
  });

  it('handles the ESP32 buttons', async () => {
    await api.put('/api/device/active-patient', { deviceId: DEVICE, patientId: 'P001' });
    const token = await api.post('/api/device/button', { deviceId: DEVICE, action: 'generate_token' });
    assert.equal(token.status, 201);
    assert.equal(token.json.token.patient_name, 'Asha Devi');
    const none = await api.post('/api/device/button', { deviceId: DEVICE, action: 'acknowledge' });
    assert.equal(none.json.message, 'No incoming patient');
    assert.equal((await api.post('/api/device/button', { deviceId: DEVICE, action: 'dance' })).status, 400);
  });

  it('registers and updates incoming ambulance patients', async () => {
    const created = await api.post('/api/ambulance/incoming', {
      patient_name: 'Ravi K', age: 61, sending_clinic: 'Village clinic 3', eta_minutes: 20, heart_rate: 110,
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.arrival_status, 'incoming');
    assert.equal(created.json.ecg_available, false);

    assert.equal((await api.get('/api/ambulance')).json.length, 1);

    const ack = await api.patch(`/api/ambulance/incoming/${created.json.id}`, { arrival_status: 'acknowledged' });
    assert.ok(ack.json.acknowledged_at);
    const arrived = await api.put(`/api/ambulance/${created.json.id}/status`, { arrival_status: 'arrived' });
    assert.equal(arrived.json.arrival_status, 'arrived');
    assert.equal((await api.patch('/api/ambulance/incoming/missing', { arrival_status: 'arrived' })).status, 404);
  });

  it('saves manual readings through /api/readings', async () => {
    const res = await api.post('/api/readings', { patient_id: 'P001', heart_rate: 80, spo2: null, temperature: null });
    assert.equal(res.status, 201);
    assert.equal(res.json.source, 'manual');
    assert.equal((await api.post('/api/readings', { patient_id: 'P001' })).status, 400);
    assert.ok((await api.get('/api/readings?limit=5')).json.length >= 1);
  });
});
