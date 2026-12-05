/*
# RuralCare initial schema (single-tenant, no auth)

1. New Tables
- `patients`: registered patients (patient_code, name, age, gender, contact_number,
  address, emergency_contact, medical_notes, created_at).
- `queue_tokens`: hospital queue tokens (token_number, patient_id FK, status:
  waiting | attending | completed, priority, called_at, completed_at, created_at).
- `ambulance_transfers`: incoming ambulance patients (patient_name, age, gender,
  sending_clinic, ambulance_id, eta_minutes, arrival_status: incoming | acknowledged |
  arrived, heart_rate, spo2, temperature, ecg_available, emergency_notes,
  acknowledged_at, created_at).
- `vital_readings`: stored measurement sessions (patient_id FK, heart_rate, spo2,
  temperature, source: device | manual | demonstration, duration_seconds, created_at).
- `device_status`: last-known state of each ESP32 device (device_id unique,
  is_connected, wifi_ssid, last_packet jsonb, max30102_status, ad8232_status,
  ds18b20_status, last_seen_at, created_at).

2. Security
- RLS enabled on all five tables.
- Grants: SELECT/INSERT/UPDATE/DELETE to anon + authenticated (single-tenant app,
  no sign-in screen; data is intentionally shared clinic data).
- Four separate CRUD policies per table, scoped TO anon, authenticated.
- service_role grant for future backend/edge integration.

3. Notes
- No auth/user_id columns: this is a kiosk-style clinic app without accounts.
- patient_code is a human-readable ID (e.g. RC-0001) generated in the app;
  unique constraint prevents duplicates.
- device_status rows are upserted by device_id, so DELETE is not granted.
*/

CREATE TABLE IF NOT EXISTS patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code text UNIQUE NOT NULL,
  name text NOT NULL,
  age integer,
  gender text,
  contact_number text,
  address text,
  emergency_contact text,
  medical_notes text,
  assigned_clinic text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS queue_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_number integer NOT NULL,
  patient_id uuid REFERENCES patients(id) ON DELETE SET NULL,
  patient_name text NOT NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','attending','completed')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','priority')),
  called_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ambulance_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_name text NOT NULL,
  age integer,
  gender text,
  sending_clinic text,
  ambulance_id text,
  eta_minutes integer,
  arrival_status text NOT NULL DEFAULT 'incoming' CHECK (arrival_status IN ('incoming','acknowledged','arrived')),
  heart_rate integer,
  spo2 integer,
  temperature numeric,
  ecg_available boolean NOT NULL DEFAULT false,
  emergency_notes text,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vital_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid REFERENCES patients(id) ON DELETE CASCADE,
  heart_rate integer,
  spo2 integer,
  temperature numeric,
  source text NOT NULL DEFAULT 'device' CHECK (source IN ('device','manual','demonstration')),
  duration_seconds integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS device_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id text UNIQUE NOT NULL,
  device_label text,
  is_connected boolean NOT NULL DEFAULT false,
  wifi_ssid text,
  last_packet jsonb,
  max30102_status text,
  ad8232_status text,
  ds18b20_status text,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_queue_tokens_status ON queue_tokens (status, created_at);
CREATE INDEX IF NOT EXISTS idx_vital_readings_patient ON vital_readings (patient_id, created_at DESC);

ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE queue_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE ambulance_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE vital_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_status ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON patients TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON queue_tokens TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ambulance_transfers TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON vital_readings TO anon, authenticated;
GRANT SELECT ON device_status TO anon, authenticated;
GRANT INSERT, UPDATE ON device_status TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON patients TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON queue_tokens TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ambulance_transfers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON vital_readings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON device_status TO service_role;

DROP POLICY IF EXISTS "patients_select" ON patients;
CREATE POLICY "patients_select" ON patients FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "patients_insert" ON patients;
CREATE POLICY "patients_insert" ON patients FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "patients_update" ON patients;
CREATE POLICY "patients_update" ON patients FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "patients_delete" ON patients;
CREATE POLICY "patients_delete" ON patients FOR DELETE
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "queue_select" ON queue_tokens;
CREATE POLICY "queue_select" ON queue_tokens FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "queue_insert" ON queue_tokens;
CREATE POLICY "queue_insert" ON queue_tokens FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "queue_update" ON queue_tokens;
CREATE POLICY "queue_update" ON queue_tokens FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "queue_delete" ON queue_tokens;
CREATE POLICY "queue_delete" ON queue_tokens FOR DELETE
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "ambulance_select" ON ambulance_transfers;
CREATE POLICY "ambulance_select" ON ambulance_transfers FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "ambulance_insert" ON ambulance_transfers;
CREATE POLICY "ambulance_insert" ON ambulance_transfers FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "ambulance_update" ON ambulance_transfers;
CREATE POLICY "ambulance_update" ON ambulance_transfers FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "ambulance_delete" ON ambulance_transfers;
CREATE POLICY "ambulance_delete" ON ambulance_transfers FOR DELETE
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "readings_select" ON vital_readings;
CREATE POLICY "readings_select" ON vital_readings FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "readings_insert" ON vital_readings;
CREATE POLICY "readings_insert" ON vital_readings FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "readings_update" ON vital_readings;
CREATE POLICY "readings_update" ON vital_readings FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "readings_delete" ON vital_readings;
CREATE POLICY "readings_delete" ON vital_readings FOR DELETE
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "device_select" ON device_status;
CREATE POLICY "device_select" ON device_status FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "device_insert" ON device_status;
CREATE POLICY "device_insert" ON device_status FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "device_update" ON device_status;
CREATE POLICY "device_update" ON device_status FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);
