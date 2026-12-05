/** Tables for alerts, referrals and offline-sync de-duplication (additive; existing tables are untouched). */
export const CARE_SCHEMA = `
CREATE TABLE IF NOT EXISTS alerts (
  id          TEXT PRIMARY KEY,
  patient_id  TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  device_id   TEXT,
  metric      TEXT NOT NULL,
  value       REAL NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('low','high')),
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  simulated   INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_open ON alerts(patient_id, metric, status);

CREATE TABLE IF NOT EXISTS referrals (
  id             TEXT PRIMARY KEY,
  referral_code  TEXT NOT NULL UNIQUE,
  patient_id     TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  from_clinic    TEXT,
  to_hospital    TEXT NOT NULL,
  reason         TEXT NOT NULL,
  urgency        TEXT NOT NULL CHECK (urgency IN ('routine','urgent','emergency')),
  heart_rate     REAL,
  spo2           REAL,
  temperature    REAL,
  status         TEXT NOT NULL CHECK (status IN ('sent','received','completed','cancelled')),
  queue_token_id TEXT REFERENCES queue(id) ON DELETE SET NULL,
  created_by     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS synced_readings (
  device_id         TEXT NOT NULL,
  client_reading_id TEXT NOT NULL,
  received_at       TEXT NOT NULL,
  PRIMARY KEY (device_id, client_reading_id)
);
`;
