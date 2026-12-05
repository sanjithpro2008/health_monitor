import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { CARE_SCHEMA } from './careSchema';
import { migrateDoctor } from './doctorSchema';

fs.mkdirSync(path.dirname(env.dbPath), { recursive: true });

export const db = new Database(env.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

const QUEUE_TABLE = (name: string) => `
CREATE TABLE IF NOT EXISTS ${name} (
  id            TEXT PRIMARY KEY,
  token_number  INTEGER NOT NULL,
  patient_id    TEXT REFERENCES patients(id) ON DELETE SET NULL,
  patient_name  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','attending','completed','cancelled')),
  priority      TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','priority')),
  called_at     TEXT,
  completed_at  TEXT,
  created_at    TEXT NOT NULL
);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS patients (
  id               TEXT PRIMARY KEY,
  patient_code     TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  age              INTEGER,
  gender           TEXT,
  contact_number   TEXT,
  address          TEXT,
  emergency_contact TEXT,
  medical_notes    TEXT,
  assigned_clinic  TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS measurements (
  id                 TEXT PRIMARY KEY,
  patient_id         TEXT REFERENCES patients(id) ON DELETE SET NULL,
  device_id          TEXT,
  heart_rate         REAL,
  spo2               REAL,
  temperature        REAL,
  heart_rate_valid   INTEGER NOT NULL DEFAULT 0,
  spo2_valid         INTEGER NOT NULL DEFAULT 0,
  temperature_valid  INTEGER NOT NULL DEFAULT 0,
  source             TEXT NOT NULL DEFAULT 'device' CHECK (source IN ('device','manual','demonstration')),
  duration_seconds   INTEGER,
  created_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_measurements_patient ON measurements(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_measurements_created ON measurements(created_at DESC);

CREATE TABLE IF NOT EXISTS ecg_batches (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id        TEXT NOT NULL,
  patient_id       TEXT,
  sample_rate      INTEGER NOT NULL,
  sequence         INTEGER NOT NULL,
  lead_off         INTEGER NOT NULL DEFAULT 0,
  lead_off_plus    INTEGER NOT NULL DEFAULT 0,
  lead_off_minus   INTEGER NOT NULL DEFAULT 0,
  simulated        INTEGER NOT NULL DEFAULT 0,
  sample_count     INTEGER NOT NULL,
  samples          TEXT NOT NULL,
  captured_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ecg_patient ON ecg_batches(patient_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS devices (
  id                TEXT PRIMARY KEY,
  device_id         TEXT NOT NULL UNIQUE,
  device_label      TEXT,
  is_connected      INTEGER NOT NULL DEFAULT 0,
  wifi_ssid         TEXT,
  last_packet       TEXT,
  max30102_status   TEXT,
  ad8232_status     TEXT,
  ds18b20_status    TEXT,
  active_patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
  last_seen_at      TEXT,
  created_at        TEXT NOT NULL
);

${QUEUE_TABLE('queue')}
CREATE INDEX IF NOT EXISTS idx_queue_status ON queue(status, priority, created_at);

CREATE TABLE IF NOT EXISTS incoming_ambulance (
  id               TEXT PRIMARY KEY,
  patient_name     TEXT NOT NULL,
  age              INTEGER,
  gender           TEXT,
  sending_clinic   TEXT,
  ambulance_id     TEXT,
  eta_minutes      INTEGER,
  arrival_status   TEXT NOT NULL DEFAULT 'incoming' CHECK (arrival_status IN ('incoming','acknowledged','arrived')),
  heart_rate       REAL,
  spo2             REAL,
  temperature      REAL,
  ecg_available    INTEGER NOT NULL DEFAULT 0,
  emergency_notes  TEXT,
  acknowledged_at  TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ambulance_created ON incoming_ambulance(created_at DESC);

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  full_name      TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('clinic','ambulance','hospital','admin')),
  organization   TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL,
  last_login_at  TEXT
);

CREATE TABLE IF NOT EXISTS activity_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ts        TEXT NOT NULL,
  user_id   TEXT,
  username  TEXT,
  action    TEXT NOT NULL,
  detail    TEXT
);
CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_log(ts DESC);
`;

/** Columns added to incoming_ambulance for the clinic -> ambulance -> hospital transfer workflow. */
const TRANSFER_COLUMNS: Array<[string, string]> = [
  ['transfer_id', 'TEXT'],
  ['patient_id', 'TEXT'],
  ['patient_code', 'TEXT'],
  ['receiving_hospital', 'TEXT'],
  ['transfer_status', `TEXT NOT NULL DEFAULT 'assigned'`],
  ['additional_info', 'TEXT'],
  ['created_by', 'TEXT'],
  ['updated_at', 'TEXT'],
];

function migrate(): void {
  // 1. incoming_ambulance: add transfer columns to databases created by an earlier version.
  const have = new Set(
    (db.prepare('PRAGMA table_info(incoming_ambulance)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  for (const [name, type] of TRANSFER_COLUMNS) {
    if (!have.has(name)) db.exec(`ALTER TABLE incoming_ambulance ADD COLUMN ${name} ${type}`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_ambulance_transfer_id ON incoming_ambulance(transfer_id)');

  // 2. queue: the CHECK constraint must allow 'cancelled'. SQLite cannot alter a CHECK, so rebuild the table once.
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'queue'`).get() as
    | { sql: string }
    | undefined;
  if (row && !row.sql.includes('cancelled')) {
    logger.info('Migrating queue table to allow cancelled tokens');
    db.transaction(() => {
      db.exec('ALTER TABLE queue RENAME TO queue_old');
      db.exec(QUEUE_TABLE('queue'));
      db.exec(
        `INSERT INTO queue (id, token_number, patient_id, patient_name, status, priority, called_at, completed_at, created_at)
         SELECT id, token_number, patient_id, patient_name, status, priority, called_at, completed_at, created_at FROM queue_old`,
      );
      db.exec('DROP TABLE queue_old');
      db.exec('CREATE INDEX IF NOT EXISTS idx_queue_status ON queue(status, priority, created_at)');
    })();
  }
}

export function initDb(): void {
  db.exec(SCHEMA);
  migrate();
  db.exec(CARE_SCHEMA);
  migrateDoctor(db);
  logger.info(`SQLite ready at ${env.dbPath}`);
}

export function nowIso(): string {
  return new Date().toISOString();
}
