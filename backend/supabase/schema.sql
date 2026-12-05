-- ============================================================================
-- RuralCare - Supabase (PostgreSQL) schema
-- Mirrors the SQLite schema in src/database/db.ts, careSchema.ts, doctorSchema.ts
--
-- HOW TO RUN: Supabase dashboard -> SQL Editor -> New query -> paste this whole
-- file -> Run. It is safe to run more than once.
--
-- Notes
--  * IDs stay TEXT (the backend generates them), so existing code keeps working.
--  * SQLite 0/1 integer flags become real BOOLEAN columns.
--  * Timestamps are timestamptz; the API returns them as ISO-8601 strings.
--  * Row Level Security is ON for every table with NO policies. The browser/anon
--    key can therefore read nothing. Only the backend, using the service_role key,
--    can access data (your Express API does its own login + role checks).
-- ============================================================================

-- ---------- patients --------------------------------------------------------
create table if not exists public.patients (
  id                 text primary key,
  patient_code       text not null unique,
  name               text not null,
  age                integer,
  gender             text,
  contact_number     text,
  address            text,
  emergency_contact  text,
  medical_notes      text,
  assigned_clinic    text,
  created_at         timestamptz not null default now()
);

-- ---------- users -----------------------------------------------------------
create table if not exists public.users (
  id             text primary key,
  username       text not null unique,
  password_hash  text not null,
  full_name      text not null,
  role           text not null check (role in ('clinic','ambulance','hospital','admin','doctor')),
  organization   text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz
);

-- ---------- devices ---------------------------------------------------------
create table if not exists public.devices (
  id                 text primary key,
  device_id          text not null unique,
  device_label       text,
  is_connected       boolean not null default false,
  wifi_ssid          text,
  last_packet        timestamptz,
  max30102_status    text,
  ad8232_status      text,
  ds18b20_status     text,
  active_patient_id  text references public.patients(id) on delete set null,
  last_seen_at       timestamptz,
  created_at         timestamptz not null default now()
);

-- ---------- measurements ----------------------------------------------------
create table if not exists public.measurements (
  id                  text primary key,
  patient_id          text references public.patients(id) on delete set null,
  device_id           text,
  heart_rate          double precision,
  spo2                double precision,
  temperature         double precision,
  heart_rate_valid    boolean not null default false,
  spo2_valid          boolean not null default false,
  temperature_valid   boolean not null default false,
  source              text not null default 'device' check (source in ('device','manual','demonstration')),
  duration_seconds    integer,
  created_at          timestamptz not null default now()
);
create index if not exists idx_measurements_patient on public.measurements (patient_id, created_at desc);
create index if not exists idx_measurements_created on public.measurements (created_at desc);

-- ---------- ecg_batches -----------------------------------------------------
create table if not exists public.ecg_batches (
  id               bigint generated always as identity primary key,
  device_id        text not null,
  patient_id       text,
  sample_rate      integer not null,
  sequence         integer not null,
  lead_off         boolean not null default false,
  lead_off_plus    boolean not null default false,
  lead_off_minus   boolean not null default false,
  simulated        boolean not null default false,
  sample_count     integer not null,
  samples          text not null,            -- JSON array stored as text, same as SQLite
  captured_at      timestamptz not null
);
create index if not exists idx_ecg_patient on public.ecg_batches (patient_id, captured_at desc);

-- ---------- queue -----------------------------------------------------------
create table if not exists public.queue (
  id            text primary key,
  token_number  integer not null,
  patient_id    text references public.patients(id) on delete set null,
  patient_name  text not null,
  status        text not null default 'waiting' check (status in ('waiting','attending','completed','cancelled')),
  priority      text not null default 'normal' check (priority in ('normal','priority')),
  called_at     timestamptz,
  completed_at  timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists idx_queue_status on public.queue (status, priority, created_at);

-- ---------- incoming_ambulance (clinic -> ambulance -> hospital transfers) ---
create table if not exists public.incoming_ambulance (
  id                  text primary key,
  patient_name        text not null,
  age                 integer,
  gender              text,
  sending_clinic      text,
  ambulance_id        text,
  eta_minutes         integer,
  arrival_status      text not null default 'incoming' check (arrival_status in ('incoming','acknowledged','arrived')),
  heart_rate          double precision,
  spo2                double precision,
  temperature         double precision,
  ecg_available       boolean not null default false,
  emergency_notes     text,
  acknowledged_at     timestamptz,
  created_at          timestamptz not null default now(),
  -- transfer workflow columns
  transfer_id         text,
  patient_id          text,
  patient_code        text,
  receiving_hospital  text,
  transfer_status     text not null default 'assigned',
  additional_info     text,
  created_by          text,
  updated_at          timestamptz
);
create index if not exists idx_ambulance_created on public.incoming_ambulance (created_at desc);
create index if not exists idx_ambulance_transfer_id on public.incoming_ambulance (transfer_id);

-- ---------- activity_log ----------------------------------------------------
create table if not exists public.activity_log (
  id        bigint generated always as identity primary key,
  ts        timestamptz not null default now(),
  user_id   text,
  username  text,
  action    text not null,
  detail    text
);
create index if not exists idx_activity_ts on public.activity_log (ts desc);

-- ---------- alerts ----------------------------------------------------------
create table if not exists public.alerts (
  id           text primary key,
  patient_id   text not null references public.patients(id) on delete cascade,
  device_id    text,
  metric       text not null,
  value        double precision not null,
  kind         text not null check (kind in ('low','high')),
  message      text not null,
  status       text not null default 'open' check (status in ('open','acknowledged','resolved')),
  simulated    boolean not null default false,
  severity     text not null default 'warning',
  recorded_at  timestamptz not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists idx_alerts_open on public.alerts (patient_id, metric, status);

-- ---------- referrals -------------------------------------------------------
create table if not exists public.referrals (
  id              text primary key,
  referral_code   text not null unique,
  patient_id      text not null references public.patients(id) on delete cascade,
  from_clinic     text,
  to_hospital     text not null,
  reason          text not null,
  urgency         text not null check (urgency in ('routine','urgent','emergency')),
  heart_rate      double precision,
  spo2            double precision,
  temperature     double precision,
  status          text not null check (status in ('sent','received','completed','cancelled')),
  queue_token_id  text references public.queue(id) on delete set null,
  created_by      text not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------- synced_readings (offline-sync de-duplication) -------------------
create table if not exists public.synced_readings (
  device_id          text not null,
  client_reading_id  text not null,
  received_at        timestamptz not null default now(),
  primary key (device_id, client_reading_id)
);

-- ---------- doctor workflow -------------------------------------------------
create table if not exists public.doctor_assignments (
  patient_id   text not null references public.patients(id) on delete cascade,
  doctor_id    text not null,
  assigned_by  text,
  assigned_at  timestamptz not null default now(),
  primary key (patient_id, doctor_id)
);

create table if not exists public.consultations (
  id              text primary key,
  patient_id      text not null references public.patients(id) on delete cascade,
  doctor_id       text not null,
  queue_token_id  text,
  symptoms        text,
  observations    text,
  diagnosis       text,
  treatment       text,
  status          text not null check (status in ('consulting','completed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------- security: lock every table to the service_role key only ---------
alter table public.patients            enable row level security;
alter table public.users               enable row level security;
alter table public.devices             enable row level security;
alter table public.measurements        enable row level security;
alter table public.ecg_batches         enable row level security;
alter table public.queue               enable row level security;
alter table public.incoming_ambulance  enable row level security;
alter table public.activity_log        enable row level security;
alter table public.alerts              enable row level security;
alter table public.referrals           enable row level security;
alter table public.synced_readings     enable row level security;
alter table public.doctor_assignments  enable row level security;
alter table public.consultations       enable row level security;
-- No policies are created on purpose: anon/authenticated roles get no access.
