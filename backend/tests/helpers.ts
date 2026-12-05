import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';

export type TestRole = 'clinic' | 'ambulance' | 'hospital' | 'admin' | 'doctor' | 'anon';

/**
 * Starts the real Express app on a random port with a throw-away SQLite file.
 * Modules are imported dynamically so DB_PATH is set before config/env.ts reads it.
 * The default client is signed in as the demo admin; use `api.as('clinic')` etc. to test other roles
 * and `api.as('anon')` for an unauthenticated caller.
 */
export async function startTestServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruralcare-test-'));
  process.env.DB_PATH = path.join(dir, 'test.db');
  process.env.LOG_LEVEL = 'error';
  process.env.DEVICE_API_KEY = '';
  process.env.SEED_DEMO_USERS = 'true';

  const { initDb, db } = await import('../src/database/db');
  initDb();
  const { seedDemoUsers, login } = await import('../src/services/authService');
  seedDemoUsers();
  const tokens: Record<TestRole, string | null> = {
    clinic: login('clinic1', 'clinic123').token,
    ambulance: login('ambulance1', 'ambulance123').token,
    hospital: login('hospital1', 'hospital123').token,
    admin: login('admin1', 'admin123').token,
    doctor: login('doctor1', 'doctor123').token,
    anon: null,
  };
  const { createApp } = await import('../src/app');

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  function client(token: string | null) {
    async function call(method: string, url: string, body?: unknown) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status, json: json as any };
    }
    return {
      get: (url: string) => call('GET', url),
      post: (url: string, body?: unknown) => call('POST', url, body),
      put: (url: string, body?: unknown) => call('PUT', url, body),
      patch: (url: string, body?: unknown) => call('PATCH', url, body),
    };
  }

  return {
    base,
    ...client(tokens.admin),
    as: (role: TestRole) => client(tokens[role]),
    withToken: (token: string) => client(token),
    async close() {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
