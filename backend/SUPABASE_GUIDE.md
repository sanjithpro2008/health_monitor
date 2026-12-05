# Supabase connection guide

Prototype only. Not a medical device.

The project uses Supabase in two separate ways:

| Part | Key used | Where it lives |
|---|---|---|
| Express backend (`src/config/supabase.ts`) | **service_role** (secret) | `backend/.env` only |
| ESP32 vitals sketch (`esp32_supabase/ruralcare_vitals`) | **anon** (public) | `secrets.h` (git-ignored) |

Never put the service_role key in firmware, the frontend, or GitHub.

## 1. Create the project

1. supabase.com -> New project. Wait until it finishes provisioning.
2. Project Settings -> API. Copy the **Project URL**, the **anon public** key and the **service_role** key.

## 2. Create the tables (SQL Editor -> New query -> paste -> Run)

1. `backend/supabase/schema.sql` (app tables used by the backend)
2. `backend/supabase/vitals.sql` (the `vitals` table for the ESP32 sketch)

`vitals.sql` turns on Row Level Security with an INSERT-only policy for `anon`. The key inside the firmware can
add rows but cannot read, change or delete anything.

## 3. Backend

In `backend/.env`:

    SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
    SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

Check the connection:

    cd "D:\Github\health monitor\backend"
    npm run supabase:test

## 4. ESP32 sketch

1. Open `backend/esp32_supabase/ruralcare_vitals/ruralcare_vitals.ino` in Arduino IDE.
2. Copy `secrets.h.example` to `secrets.h` in the same folder; fill in Wi-Fi name, password, Supabase URL, **anon** key.
3. Libraries: ArduinoJson **7.x**, Adafruit SSD1306, Adafruit GFX, OneWire, DallasTemperature.
4. Board: ESP32 Dev Module. Use a 2.4 GHz network (the ESP32 cannot join 5 GHz).
5. Upload, open Serial Monitor at 115200. Each reading prints `Supabase HTTP: 201` when the row is saved.
   The OLED shows `DB:OK` or `DB:ERR` on the last line.

## 5. Check the data

Supabase -> Table Editor -> `vitals`. New rows appear every 2 seconds. The Table Editor works because you are
logged in as the project owner; the anon key itself cannot read rows (no SELECT policy, by design). To show
these rows in the web app, read them from the Express backend with the service_role key.

## 5b. Show the ESP32 on the dashboard (bridge)

The backend polls the `vitals` table every 2 s (`src/services/supabaseBridge.ts`) and feeds new rows into the normal
telemetry pipeline. Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`.

1. `npm run dev` in `backend`. The log shows `Supabase bridge started, following "vitals" after row N`.
2. Register a patient in the web app. Either give it patient code `PATIENT001` (matches the sketch), or select the
   patient for device `RURALCARE_ESP32_01` on the monitoring page.
3. Only rows created AFTER the backend starts are forwarded.
4. Shown: device online, temperature, ECG lead-off state, alerts, and the live ECG trace when the sketch
   `esp32_supabase/ruralcare_vitals_ecg` is used (run `supabase/ecg_stream.sql` once; ECG is 100 Hz, uploaded in
   2-second batches, so the trace lags by a few seconds). Not shown: heart rate and SpO2 (no MAX30102).
   Set `SUPABASE_BRIDGE=false` in `.env` to switch the bridge off.

## 6. Common errors

| Serial shows | Cause / fix |
|---|---|
| `-1` | Wi-Fi not connected |
| `-2` | Bad `SUPABASE_URL` |
| `-11` | Request timed out; weak Wi-Fi or hotspot data off |
| `401` | Wrong or missing anon key |
| `404` | `vitals` table not created (run `vitals.sql`) |
| `42501` / `403` | RLS policy missing; re-run `vitals.sql` |
| `400` with a column name | Column in the sketch does not match the table |
| `temperature_c` empty | DS18B20 not detected (stored as null, not -127); check the 4.7 k pull-up on GPIO4 |

## 7. Known limits

- The anon key is public, so anyone who extracts it can insert fake rows. Fine for a demo; for real use add a
  device-specific key or an Edge Function that validates devices.
- `client.setInsecure()` skips TLS certificate checking. Acceptable on a hackathon network only.
- Rows are not deleted automatically; clear the table before a demo if you want a clean chart.
- `ecg_raw` is a once-per-2-seconds raw ADC sample, not a usable ECG waveform.
- Alert limits are placeholders until a clinician confirms them.
