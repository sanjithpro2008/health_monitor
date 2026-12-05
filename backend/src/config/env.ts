import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const DEV_JWT_SECRET = 'ruralcare-dev-secret-change-me';

export const env = {
  port: num(process.env.PORT, 5000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: path.resolve(process.env.DB_PATH || './data/ruralcare.db'),
  corsOrigins: (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  deviceApiKey: process.env.DEVICE_API_KEY || '',
  deviceTimeoutMs: num(process.env.DEVICE_TIMEOUT_MS, 10_000),
  telemetryStoreIntervalMs: num(process.env.TELEMETRY_STORE_INTERVAL_MS, 5_000),
  ecgMaxStoredBatches: num(process.env.ECG_MAX_STORED_BATCHES, 2_000),
  /** Max ECG batches waiting in memory for a SQLite flush (bounded buffer). */
  ecgWriteBufferMax: 500,
  /** ECG batches older than this (device-side age) are stored but not broadcast as live. */
  ecgStaleBroadcastMs: 5_000,
  logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),
  version: '1.1.0',

  /** Secret used to sign login tokens (JWT, HS256). Set JWT_SECRET in .env for anything beyond a demo. */
  jwtSecret: process.env.JWT_SECRET || DEV_JWT_SECRET,
  jwtSecretIsDefault: !process.env.JWT_SECRET,
  jwtExpiresHours: num(process.env.JWT_EXPIRES_HOURS, 12),
  /** Creates the demo accounts (clinic/ambulance/hospital/admin) on first start when the users table is empty. */
  seedDemoUsers: (process.env.SEED_DEMO_USERS ?? 'true').toLowerCase() !== 'false',

  /** Supabase (PostgreSQL). Use the SERVICE ROLE key, server-side only. Never put it in the frontend. */
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
};
