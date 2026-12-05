# RuralCare integration, testing and deployment guide

Prototype only. Not a medical device. Alert limits are demo placeholders that a clinician must confirm.

## 1. Start

Backend (Node 20+), PowerShell:

    cd "D:\Github\health monitor\backend"
    npm install
    copy .env.example .env     # first time only; do not overwrite an existing .env
    npm run typecheck
    npm test
    npm run dev                # production style: npm run build; npm start

Frontend, second terminal:

    cd "D:\Github\health monitor\frontend"
    npm install
    npm run dev

Frontend `.env`:

    VITE_API_BASE_URL=http://localhost:5000
    VITE_WS_URL=ws://localhost:5000/ws

Environment (`backend/.env`): set `JWT_SECRET` (long random text) and `DEVICE_API_KEY`; set
`SEED_DEMO_USERS=false` once real accounts exist. Other keys are documented in `.env.example`.

Database: SQLite, created automatically at `DB_PATH` on start. No server to install. The new tables are added
to an existing database. Back it up by copying the `data` folder while the backend is stopped.

## 2. Authentication

Base URL: `http://<backend-ip>:5000/api`. Send `Authorization: Bearer <token>` on every call except
`/health`, `/auth/login` and `/device/*` ESP32 posts (those use `x-api-key`).

    POST /auth/login   {"username":"clinic1","password":"clinic123"}
    200 {"token":"...","user":{"id":"...","username":"clinic1","full_name":"Demo Clinic Staff","role":"clinic","organization":"Rampur Primary Health Centre"}}

Demo accounts: clinic1/clinic123, ambulance1/ambulance123, hospital1/hospital123, admin1/admin123.
Doctors have their own role: doctor1/doctor123 (see section 10).

Errors: `{"error":"ValidationError","message":"..."}` with 400, 401, 403, 404, 409 or 501.

## 3. REST API

### Patients and records
    POST /patients  {"name":"Asha Devi","age":54,"gender":"Female","medical_notes":"Hypertension"}
    201 {"id":"...","patient_code":"RC-0001","name":"Asha Devi", ...}
    GET /patients?search=asha        GET /patients/:idOrCode
    GET /patients/:id/history        newest first
    GET /patients/:id/ecg
    POST /readings  {"patient_id":"RC-0001","heart_rate":72,"spo2":98,"temperature":36.6,"source":"manual"}

Medical history is the free-text `medical_notes` field.

### Live readings (ESP32)
    PUT /device/active-patient  {"deviceId":"RURALCARE-ESP32-01","patientId":"<patient id>"}
    POST /device/telemetry
    {"deviceId":"RURALCARE-ESP32-01","patientId":"RC-0001","clientReadingId":"9f3a-120000",
     "heartRate":null,"spo2":null,"temperature":null,
     "heartRateValid":false,"spo2Valid":false,"temperatureValid":false}
    200 {"accepted":true,"stored":false,"live":true,"patientId":"...","patientCode":"RC-0001","warnings":[],
         "valid":{"heartRate":false,"spo2":false,"temperature":false}}
    GET /devices     GET /device/status

Offline sync (each reading needs `patientId`, `clientReadingId`, and `timestamp` or `capturedAtMs` + batch `sentAtMs`):

    POST /device/telemetry/batch  {"deviceId":"...","readings":[{...}, {...}]}   (1-200)
    200 {"received":2,"stored":2,"duplicates":0,"results":[...]}

### Emergency alerts (clinic, admin)
Raised when heart rate < 50 or > 120, SpO2 < 92, or temperature > 38 (edit `THRESHOLDS` in
`src/services/careService.ts`). One unresolved alert per patient, measure and direction.

    GET /alerts?status=open
    [{"id":"...","patient_id":"...","metric":"spo2","value":85,"kind":"low","status":"open",
      "simulated":1,"message":"[SIMULATED] spo2 low: 85 %", ...}]
    POST /alerts/:id/acknowledge      POST /alerts/:id/resolve

### Referrals and QR
    POST /referrals  (clinic) {"patient_id":"RC-0001","to_hospital":"District Hospital","reason":"Chest pain","urgency":"urgent"}
    201 {"id":"...","referral_code":"RF-0001-7C2A","status":"sent", ...}
    GET /referrals            GET /referrals/:idOrCode
    GET /referrals/:idOrCode/qr
    200 {"referral_code":"RF-0001-7C2A","qr_data_url":"data:image/png;base64,..."}   use as <img src>
    POST /referrals/:idOrCode/token   (hospital) -> {"referral":{...},"token":{...},"created":true}
    PATCH /referrals/:id/status       {"status":"received"|"completed"|"cancelled"}

The QR holds only the referral code. `to_hospital` must match the hospital account's organization
(`GET /lookups` lists them).

### Ambulance
    POST /ambulance/incoming  {"patient_id":"RC-0001","receiving_hospital":"District Hospital","eta_minutes":25}
    GET /ambulance/incoming   GET /ambulance/incoming/:id
    PATCH /ambulance/incoming/:id/assignment  {"ambulance_id":"AMB-01","eta_minutes":18}   crews: ETA only
    PATCH /ambulance/incoming/:id             {"transfer_status":"accepted"}   (ambulance)
        assigned -> accepted -> picked_up -> on_the_way -> arrived -> completed
    PATCH /ambulance/incoming/:id             {"arrival_status":"acknowledged"|"arrived"}   (hospital)

### Hospital queue and doctor dashboard (hospital, admin)
    GET /queue   GET /queue?scope=today   GET /queue/stats
    POST /queue  {"patient_id":"RC-0001","priority":"normal"}
    POST /queue/next  {"complete_current":true}
    PUT /queue/:id/status    {"status":"waiting"|"attending"|"completed"|"cancelled"}
    PUT /queue/:id/priority  {"priority":"priority"}

Consultation status is the queue token status. The dashboard combines `/queue`, `/referrals` and `/ambulance/incoming`.

## 4. Realtime

The backend uses a plain WebSocket, **not Socket.IO**: `ws://<ip>:5000/ws?token=<token>`.
Do not use `socket.io-client`; it cannot connect. Message: `{"event":"...","payload":{...},"ts":"..."}`.
The existing `frontend/src/services/socketClient.ts` already handles this and reconnects.

| Event | Received by (admin receives all) |
|---|---|
| sensor_update, ecg_samples, device_status | clinic |
| alert_created, alert_updated | clinic |
| referral_created, referral_updated | addressed hospital, originating clinic |
| ambulance_patient, transfer_status_update | related clinic, hospital, ambulance |
| queue_update | hospital |
| notification | roles in `audience` |

Bolt frontend work still needed: add the four new events to `WsEventMap`, add API calls and screens for
alerts, referrals, QR, ETA update. Re-fetch lists after a reconnect.

## 5. ESP32

Firmware: `backend/esp32` (copy to a folder named `ruralcare_esp32` for Arduino IDE).
Board: ESP32 Dev Module. Libraries: SparkFun MAX3010x Pulse and Proximity Sensor Library, OneWire,
DallasTemperature, Adafruit SSD1306, Adafruit GFX, ArduinoJson 7.x.

In `config.h` set `WIFI_SSID`, `WIFI_PASSWORD`, `BACKEND_HOST` (laptop IPv4 from `ipconfig`, never localhost),
`BACKEND_PORT`, `API_KEY` (same as `DEVICE_API_KEY`). Wiring and pins: README section 4.

Offline limit: readings wait in RAM only (about 30 s of vitals, 8 s of ECG) and are lost on power-off.
The firmware replays them one at a time through `/device/telemetry`; it does not call the batch route.

Use battery power while ECG electrodes are on a person.

## 6. Local network test

1. Laptop, ESP32 and other devices on the same 2.4 GHz Wi-Fi (guest networks often block device-to-device traffic).
2. Allow Node.js through Windows Firewall on private networks.
3. From a phone open `http://<laptop-ip>:5000/api/health`.
4. For a frontend opened from another device: use the laptop IP in the frontend `.env`, run `npm run dev -- --host`,
   restart Vite after editing `.env`.
5. Without hardware: `npm run simulate -- --patient RC-0001` (data is labelled simulated).

## 7. Common errors

| Problem | Fix |
|---|---|
| `Cannot find module 'qrcode'` or 501 on /qr | `npm install` in backend |
| `better-sqlite3` install fails | Use a Node LTS version; reinstall |
| 401 on API calls | Log in again; send the Bearer token |
| 401 on ESP32 posts | `API_KEY` differs from `DEVICE_API_KEY` |
| 403 | Wrong role for that route |
| 404 for a referral that exists | Account organization does not match the referral |
| WebSocket closes at once | Missing/expired `?token=`, or a Socket.IO client |
| CORS error | Add the frontend origin to `CORS_ORIGINS` |
| Port in use | Change `PORT` and the frontend / ESP32 settings |
| Readings not saved | Check `warnings`; assign an active patient |

## 8. Real versus simulated

- Real: REST API, login and roles, SQLite storage, WebSocket, queue, transfers, alerts, referrals.
- Simulated: `scripts/simulate-device.ts` and the test data; the frontend ambulance map (`SimulatedAmbulanceMap.tsx`).
- Not implemented: GPS tracking, automatic ambulance dispatch (staff assign), SMS/push, diagnosis or triage,
  configurable thresholds screen, structured medical history, offline storage that survives ESP32 power loss.
- ETA is typed in by staff, not calculated. SpO2 is an uncalibrated estimate.
- Known limit: clinic accounts can see all patients, not only their own clinic's. Use only test data.

## 9. Checklist: seven functions

- [ ] Patient registration and records: register, search, open history.
- [ ] Live monitoring: real ESP32 values on the clinic dashboard; remove finger, value shows as unavailable.
- [ ] Emergency alerts: simulator or test value raises one alert; acknowledge and resolve.
- [ ] Digital referral and QR: create, show QR, scan it, text equals the referral code.
- [ ] Ambulance: request, assign, change ETA, walk through every status.
- [ ] Hospital queue and consultation: token from referral, call, complete.
- [ ] Offline sync: stop the backend for 15 s, restart, check the ESP32 readings arrive once.

"Seven" is an interpretation of the brief; the eight scenarios in `tests/e2e.test.ts` cover the same ground.

## 10. Doctor role (overrides the role tables above where they differ)

A doctor's organization must equal the hospital name. A doctor can see a patient who is assigned to them, or who
has a non-cancelled referral to their hospital. Admin creates doctor accounts in User Management.

    GET /doctor/overview, /doctor/patients                      doctor
    GET /doctors                                                hospital, admin
    POST /assignments {"patient_id","doctor_id"}                hospital, admin
    DELETE /assignments/:patientId/:doctorId                    hospital, admin
    GET /patients/:id/consultations                             doctor, admin
    POST /consultations, PATCH /consultations/:id               doctor
    GET /patients/:id/referrals
    POST /referrals/verify {"code"}   404 invalid, 410 expired  hospital, doctor, admin
    GET /alerts?patient_id=, GET /alerts/:id                    clinic, doctor, admin

Doctors can also read their patients' record, history and ECG, view the queue, call next, set a token to
attending or completed, and receive sensor_update, ecg_samples, alert_*, referral_*, queue_update and notification.
Codes expire after 7 days, or when the referral is completed or cancelled. The queue is a single hospital queue.
SQLite migration on start: adds the doctor role (users table rebuilt, rows kept), alerts.severity,
doctor_assignments and consultations. Back up the data folder first.
