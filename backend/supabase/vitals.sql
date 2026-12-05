-- Table for the ESP32 sketch that posts directly to Supabase (REST).
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.vitals (
  id                  bigint generated always as identity primary key,
  patient_id          text,
  device_id           text,
  temperature_c       double precision,
  ecg_raw             integer,
  lead_off            boolean,
  temperature_status  text,
  ecg_status          text,
  patient_permitted   boolean,
  created_at          timestamptz not null default now()
);
create index if not exists idx_vitals_patient on public.vitals (patient_id, created_at desc);

alter table public.vitals enable row level security;

-- The device key is public (it sits in the firmware), so it may only INSERT.
-- No select/update/delete policy exists, so nobody can read or change rows with it.
drop policy if exists "device insert only" on public.vitals;
create policy "device insert only" on public.vitals
  for insert to anon
  with check (true);
