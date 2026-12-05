-- Live ECG batches posted by the ESP32 sketch (ruralcare_vitals_ecg). Run once in Supabase: SQL Editor -> New query -> Run.
-- Insert-only for the public (anon / publishable) key, same model as public.vitals.

create table if not exists public.ecg_stream (
  id           bigint generated always as identity primary key,
  device_id    text,
  patient_id   text,
  sample_rate  integer not null default 100,
  sequence     bigint  not null default 0,
  lead_off     boolean not null default false,
  samples      jsonb   not null,          -- array of 12-bit ADC values (0-4095)
  created_at   timestamptz not null default now()
);
create index if not exists idx_ecg_stream_created on public.ecg_stream (created_at desc);

alter table public.ecg_stream enable row level security;

drop policy if exists "device insert only" on public.ecg_stream;
create policy "device insert only" on public.ecg_stream
  for insert to anon
  with check (true);

notify pgrst, 'reload schema';

-- Optional housekeeping (about 43,000 rows per day while the device runs). Run when you want a clean table:
--   delete from public.ecg_stream where created_at < now() - interval '1 hour';
