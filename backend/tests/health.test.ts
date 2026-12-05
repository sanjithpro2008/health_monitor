import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestServer } from './helpers';

describe('health check', () => {
  let api: Awaited<ReturnType<typeof startTestServer>>;
  before(async () => {
    api = await startTestServer();
  });
  after(async () => {
    await api.close();
  });

  it('GET /api/health returns ok with connection summary', async () => {
    const res = await api.get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.status, 'ok');
    assert.equal(res.json.database, 'ok');
    assert.equal(res.json.websocket.path, '/ws');
    assert.equal(res.json.devices.connected, 0);
  });

  it('unknown routes return a JSON 404', async () => {
    const res = await api.get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.json.error, 'NotFound');
  });
});
