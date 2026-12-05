import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestServer } from './helpers';

describe('RuralCare authentication, roles and transfer workflow', () => {
  let api: Awaited<ReturnType<typeof startTestServer>>;
  before(async () => {
    api = await startTestServer();
  });
  after(async () => {
    await api.close();
  });

  it('signs users in and rejects bad credentials', async () => {
    const anon = api.as('anon');
    assert.equal((await anon.post('/api/auth/login', { username: 'clinic1', password: 'wrong-password' })).status, 401);
    const ok = await anon.post('/api/auth/login', { username: 'clinic1', password: 'clinic123' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user.role, 'clinic');
    assert.ok(ok.json.token);
    assert.equal(ok.json.user.password_hash, undefined);
    const me = await api.withToken(ok.json.token).get('/api/auth/me');
    assert.equal(me.json.user.username, 'clinic1');
  });

  it('protects the API on the server, not only in the menu', async () => {
    assert.equal((await api.as('anon').get('/api/patients')).status, 401);
    assert.equal((await api.as('ambulance').get('/api/patients')).status, 403);
    assert.equal((await api.as('clinic').get('/api/queue')).status, 403);
    assert.equal((await api.as('hospital').post('/api/patients', { name: 'Nope' })).status, 403);
    assert.equal((await api.as('clinic').get('/api/admin/users')).status, 403);
    assert.equal((await api.as('hospital').get('/api/admin/logs')).status, 403);
    assert.equal((await api.as('admin').get('/api/admin/users')).status, 200);
    // ESP32 endpoints do not need a user login
    const t = await api.as('anon').post('/api/device/telemetry', { deviceId: 'AUTH-TEST', heartRate: null, heartRateValid: false });
    assert.equal(t.status, 200);
  });

  it('runs the clinic -> ambulance -> hospital transfer workflow', async () => {
    const clinic = api.as('clinic');
    const ambulance = api.as('ambulance');
    const hospital = api.as('hospital');

    const patient = await clinic.post('/api/patients', {
      name: 'Transfer Patient',
      age: 47,
      gender: 'Male',
      patient_code: 'T001',
      assigned_clinic: 'Rampur Primary Health Centre',
    });
    assert.equal(patient.status, 201);

    const lookups = await clinic.get('/api/lookups');
    assert.ok(lookups.json.hospitals.includes('District Hospital'));

    const created = await clinic.post('/api/ambulance/incoming', {
      patient_id: 'T001',
      receiving_hospital: 'District Hospital',
      eta_minutes: 30,
      emergency_notes: 'Chest pain',
    });
    assert.equal(created.status, 201);
    assert.match(created.json.transfer_id, /^TRF-\d{8}-0001$/);
    assert.equal(created.json.transfer_status, 'assigned');
    assert.equal(created.json.patient_name, 'Transfer Patient');
    assert.equal(created.json.heart_rate, null, 'missing readings must stay null, never 0');
    assert.equal(created.json.ecg_available, false);
    const id = created.json.id as string;

    // The receiving hospital and the (unassigned) ambulance crew both see it.
    assert.equal((await hospital.get('/api/ambulance/incoming')).json.length, 1);
    assert.equal((await ambulance.get('/api/ambulance/incoming')).json.length, 1);

    // Ambulance workflow must go step by step.
    const skip = await ambulance.patch(`/api/ambulance/incoming/${id}`, { transfer_status: 'picked_up' });
    assert.equal(skip.status, 409);
    const accepted = await ambulance.patch(`/api/ambulance/incoming/${id}`, { transfer_status: 'accepted' });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.json.ambulance_id, 'AMB-01');

    // Roles are separated: crews cannot confirm hospital arrival, hospital cannot drive the ambulance.
    assert.equal((await ambulance.patch(`/api/ambulance/incoming/${id}`, { arrival_status: 'arrived' })).status, 403);
    assert.equal((await hospital.patch(`/api/ambulance/incoming/${id}`, { transfer_status: 'picked_up' })).status, 403);
    assert.equal((await clinic.patch(`/api/ambulance/incoming/${id}`, { transfer_status: 'picked_up' })).status, 403);

    for (const step of ['picked_up', 'on_the_way', 'arrived']) {
      const r = await ambulance.patch(`/api/ambulance/incoming/${id}`, { transfer_status: step });
      assert.equal(r.status, 200);
      assert.equal(r.json.transfer_status, step);
    }
    const seen = await hospital.get(`/api/ambulance/incoming/${id}`);
    assert.equal(seen.json.arrival_status, 'arrived');

    const ack = await hospital.patch(`/api/ambulance/incoming/${id}`, { arrival_status: 'acknowledged' });
    assert.equal(ack.status, 200);
    assert.ok(ack.json.acknowledged_at);

    const done = await ambulance.patch(`/api/ambulance/incoming/${id}`, { transfer_status: 'completed' });
    assert.equal(done.json.transfer_status, 'completed');
    // The clinic sees the final status too.
    assert.equal((await clinic.get(`/api/ambulance/incoming/${id}`)).json.transfer_status, 'completed');
  });

  it('keeps transfers private to the receiving hospital', async () => {
    const admin = api.as('admin');
    const made = await admin.post('/api/admin/users', {
      username: 'hospital2',
      password: 'hospital-two-1',
      full_name: 'Other Hospital Staff',
      role: 'hospital',
      organization: 'Other Hospital',
    });
    assert.equal(made.status, 201);
    const login = await api.as('anon').post('/api/auth/login', { username: 'hospital2', password: 'hospital-two-1' });
    const other = api.withToken(login.json.token);
    assert.equal((await other.get('/api/ambulance/incoming')).json.length, 0);
    const first = (await admin.get('/api/ambulance')).json[0];
    assert.equal((await other.get(`/api/ambulance/incoming/${first.id}`)).status, 403);
  });

  it('manages users and deactivation takes effect immediately', async () => {
    const admin = api.as('admin');
    assert.equal((await admin.post('/api/admin/users', { username: 'x', password: 'short', full_name: 'X', role: 'clinic' })).status, 400);
    assert.equal(
      (await admin.post('/api/admin/users', { username: 'clinic1', password: 'password-123', full_name: 'Dup', role: 'clinic' })).status,
      409,
    );

    const created = await admin.post('/api/admin/users', {
      username: 'temp.user',
      password: 'temporary-123',
      full_name: 'Temp User',
      role: 'ambulance',
      organization: 'AMB-02',
    });
    const login = await api.as('anon').post('/api/auth/login', { username: 'temp.user', password: 'temporary-123' });
    const temp = api.withToken(login.json.token);
    assert.equal((await temp.get('/api/auth/me')).status, 200);

    const off = await admin.patch(`/api/admin/users/${created.json.id}`, { is_active: false });
    assert.equal(off.json.is_active, false);
    assert.equal((await temp.get('/api/auth/me')).status, 401);
    assert.equal((await api.as('anon').post('/api/auth/login', { username: 'temp.user', password: 'temporary-123' })).status, 403);

    const adminUser = (await admin.get('/api/admin/users')).json.find((u: any) => u.username === 'admin1');
    assert.equal((await admin.patch(`/api/admin/users/${adminUser.id}`, { is_active: false })).status, 409);

    const logs = await admin.get('/api/admin/logs');
    assert.ok(logs.json.some((l: any) => l.action === 'user_created'));
    const overview = await admin.get('/api/admin/overview');
    assert.ok(overview.json.users_total >= 5);
  });

  it('supports cancelled queue tokens', async () => {
    const hospital = api.as('hospital');
    const t = await hospital.post('/api/queue', { patient_name: 'Cancel Me' });
    assert.equal(t.status, 201);
    const cancelled = await hospital.put(`/api/queue/${t.json.id}/status`, { status: 'cancelled' });
    assert.equal(cancelled.json.status, 'cancelled');
    const active = await hospital.get('/api/queue');
    assert.ok(!active.json.some((x: any) => x.id === t.json.id));
    const today = await hospital.get('/api/queue?scope=today');
    assert.ok(today.json.some((x: any) => x.id === t.json.id && x.status === 'cancelled'));
    assert.equal((await hospital.get('/api/queue/stats')).json.cancelled_today, 1);
  });
});
