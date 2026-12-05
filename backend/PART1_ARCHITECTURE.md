# RuralCare – Part 1: Architecture, Database, API and Plan

Status: DESIGN ONLY. No backend code has been changed. Part 2 starts after confirmation.

## 0. What already exists (inspected in `backend/`)

The repo already has a working TypeScript backend: Express + better-sqlite3 + `ws` WebSocket + zod + JWT auth,
ESP32 firmware, a device simulator and tests. Already covered:

| Requirement | Status |
|---|---|
| Patient registration, unique code (`RC-0001` / custom), retrieve records | Done (basic fields, no structured medical history) |
| Live vitals + ECG from ESP32, stored with timestamps | Done |
| Roles + JWT auth + role-filtered REST and WebSocket | Done (clinic, ambulance, hospital, admin) |
| Queue: tokens, staff-set priority, waiting/attending/completed | Done |
| Ambulance/transfer: incoming patient, ETA, status | Partly (one table `incoming_ambulance`, no fleet, no assignment) |
| Offline sync | Partly (ESP32 keeps ~8 s ECG / ~30 s vitals in RAM; no dedupe key) |
| Threshold alerts + acknowledge/resolve | MISSING |
| Digital referral + Referral ID + QR | MISSING |
| Structured medical history | MISSING |
| Configurable thresholds | MISSING |

So Part 2 is "add the missing pieces to the existing code", not a rewrite.

## 1. Decisions that need your confirmation

1. **Socket.IO vs existing `ws`.** Your brief says Socket.IO. The backend and the Bolt frontend
   (`src/services/socketClient.ts`) use plain WebSocket (`/ws?token=...`). Switching means rewriting the hub and the
   frontend client and re-testing realtime. Recommendation: KEEP `ws` (same events, same behaviour as Socket.IO
   rooms, already role-filtered). Choose Socket.IO only if a judge/requirement needs it.
2. **Offline storage on the ESP32.** RAM buffer survives Wi-Fi/backend outages of seconds, not power loss or long outages.
   Recommendation: add a small LittleFS queue (JSON lines) for vitals only, ECG stays RAM-only.
3. **Default alert thresholds** are placeholders, editable by staff, and must be confirmed by a clinician.
   Alerts are flags for staff attention, never a diagnosis and never an automatic triage priority.
4. **Keep the existing `incoming_ambulance` table name** (the frontend calls `/api/ambulance*`) and extend it,
   instead of renaming it to `transfers`.

## 2. Architecture

```
ESP32 --HTTP POST (x-api-key)--> Express API --> SQLite (WAL)
 (MAX30102, AD8232, DS18B20,         |  |-- services (patients, readings, alerts, referrals, ambulances, queue)
  OLED; offline buffer)              |  '-- alert engine runs on every stored measurement
                                     '--> ws hub (/ws?token=JWT) --> React (Bolt): role-filtered events
React --HTTP + JWT--> REST API
```

Layers (already in place): `routes -> middleware (auth, validation) -> controllers -> services -> database`.
New code follows the same layering: one service + one controller section per feature.

## 3. Roles and access

| Role | Can do |
|---|---|
| clinic | Register patients, view own patients/readings/ECG/devices, create referrals + transfer requests, view/ack/resolve alerts |
| ambulance | See assigned transfers, update ambulance status and ETA |
| hospital | See incoming referrals/transfers for own hospital, retrieve referral by code/QR, manage queue and priority |
| admin | Everything, manage users, devices, ambulances, thresholds, logs |

Auth: username + password (hashed in `users`), JWT (12 h), `requireAuth` + `requireRole` on every route,
`activity_log` for auditing. ESP32 uses `x-api-key` only on `/api/device/*`.

Secure patient-data access rules (enforced in services, not just routes):
1. No token, no data. WebSocket also needs a token and receives only events its role may see (already implemented).
2. Clinic sees patients of its organisation; hospital sees a patient only through a referral/transfer addressed to it
   (or a queue token); ambulance sees only the transfer details needed for transport.
3. Referral lookup by code/QR is authenticated; the QR holds only the Referral ID, never medical data.
4. Every read of a referral by a hospital and every alert state change is written to `activity_log`.
5. Hardware endpoints cannot read any data; they only write telemetry.

## 4. Database (SQLite)

Existing tables kept as they are: `users`, `patients`, `measurements`, `ecg_batches`, `devices`, `queue`,
`incoming_ambulance`, `activity_log`.

Additive changes (migrations use `ALTER TABLE ... ADD COLUMN` / `CREATE TABLE IF NOT EXISTS`, same pattern as `db.ts`):

```
measurements        + client_reading_id TEXT, captured_at TEXT, synced INTEGER DEFAULT 1
                    + UNIQUE INDEX (device_id, client_reading_id)        -- duplicate prevention

patient_history     id, patient_id -> patients, entry_type (condition|allergy|medication|visit_note),
                    description, recorded_by -> users, recorded_at

alert_thresholds    id, metric (heart_rate|spo2|temperature), severity (warning|critical),
                    low REAL, high REAL, enabled, updated_by, updated_at      UNIQUE(metric, severity)

alerts              id, patient_id, device_id, measurement_id, metric, value, severity, kind (low|high),
                    message, status (open|acknowledged|resolved), created_at,
                    acknowledged_by, acknowledged_at, resolved_by, resolved_at, resolution_note

referrals           id, referral_code UNIQUE (RF-0001), patient_id, from_clinic, to_hospital,
                    created_by -> users, reason, clinical_observations,
                    heart_rate, spo2, temperature, measurement_id, alert_id (nullable),
                    urgency (routine|urgent|emergency, set by staff), status
                    (created|sent|received|accepted|completed|cancelled), created_at, received_at

ambulances          id, vehicle_code UNIQUE, driver_name, organization,
                    status (available|assigned|en_route|at_pickup|transporting|arrived|out_of_service),
                    current_transfer_id, updated_at

incoming_ambulance  + referral_id, ambulance_ref (FK to ambulances), assigned_at, eta_updated_at
queue               + referral_id, source (walk_in|referral|ambulance)
```

Relationships: patient 1-n measurements / ecg_batches / alerts / referrals / patient_history;
referral 1-0..1 transfer (`incoming_ambulance`); transfer n-1 ambulance; referral 1-0..1 queue token;
alert 0..1-1 measurement; users create referrals, acknowledge and resolve alerts.

## 5. REST API

Existing endpoints stay unchanged (see `backend/README.md` section 5 and `src/routes/index.ts`). New endpoints:

| Area | Method and path | Roles |
|---|---|---|
| Medical history | `GET/POST /api/patients/:id/medical-history` | clinic, admin (GET also hospital with a referral) |
| Alerts | `GET /api/alerts?status=&patient=` | clinic, admin |
| | `GET /api/alerts/:id` | clinic, admin |
| | `POST /api/alerts/:id/acknowledge` | clinic, admin |
| | `POST /api/alerts/:id/resolve` `{note}` | clinic, admin |
| Thresholds | `GET /api/alert-thresholds`, `PUT /api/alert-thresholds/:id` | read: clinic/admin, write: admin |
| Referrals | `POST /api/referrals` | clinic |
| | `GET /api/referrals`, `GET /api/referrals/:idOrCode` | clinic (own), hospital (addressed to it), admin |
| | `GET /api/referrals/:idOrCode/qr` (PNG, encodes the code only) | clinic, hospital, admin |
| | `PATCH /api/referrals/:id/status` | hospital, admin |
| | `POST /api/queue/from-referral` `{referral_id}` | hospital |
| Ambulances | `GET /api/ambulances`, `POST /api/ambulances`, `PATCH /api/ambulances/:id` | admin (GET: all roles) |
| | `POST /api/ambulance/incoming/:id/assign` `{ambulance_id, eta_minutes}` | clinic, hospital, admin |
| | `PATCH /api/ambulance/incoming/:id` (existing, extended with ETA) | ambulance, hospital, admin |
| Offline sync | `POST /api/device/telemetry/batch` `{deviceId, readings:[{clientReadingId, capturedAtMs, ...}]}` | device key |

## 6. Communication flow

1. Clinic staff registers the patient, picks the active patient for the ESP32 (`PUT /device/active-patient`).
2. ESP32 sends telemetry once per second and ECG batches. Each telemetry packet gets a `clientReadingId`
   (boot id + counter) and `capturedAtMs`.
3. Backend validates, stores one measurement per interval, then the **alert engine** compares the value with enabled
   thresholds. A crossing creates an `alerts` row (no duplicate while one is still open for that patient + metric).
4. Hub pushes `sensor_update` / `ecg_samples` / `alert_created` to clinic users live.
5. Clinic creates a referral (vitals snapshot + observations) -> code + QR; `referral_created` goes to the target hospital.
6. Clinic/hospital assigns an ambulance; ambulance staff update status and ETA; `ambulance_patient` and
   `transfer_status_update` events go to the clinic and the receiving hospital.
7. Hospital scans/enters the referral code, marks it received, and creates a queue token; staff set priority.
8. Queue changes are pushed as `queue_update` to hospital users.

Offline sync: the ESP32 keeps unsent readings (RAM; optionally LittleFS), and on reconnect sends them oldest-first to
`/device/telemetry/batch`. The backend uses `INSERT OR IGNORE` on `(device_id, client_reading_id)`, so retries never
create duplicates. Replayed readings are stored with their original `captured_at` and are not shown as live.

## 7. Realtime distribution (existing `ws` hub)

Connect to `ws://host:5000/ws?token=<JWT>`. The hub checks the token on connect and filters every event by role
(and organisation for transfers). New events to add: `alert_created`, `alert_updated`, `referral_created`,
`referral_updated`, `ambulance_updated`. They follow the existing envelope `{ event, payload, data, ts }` and are added
to `isVisibleTo` so no role sees more than its REST permissions allow. Frontend rule: on reconnect, re-fetch lists.
(If you choose Socket.IO instead: same events, rooms `role:<role>` and `org:<name>`, JWT in the handshake.)

## 8. Implementation plan (suggested Part 2 steps)

1. DB migrations (new tables and columns) + types + zod schemas.
2. Thresholds + alert engine hooked into the telemetry service; alerts endpoints; WS events.
3. Referrals + QR (add the `qrcode` package) + queue-from-referral.
4. Ambulance fleet + assignment + ETA.
5. Medical history endpoints.
6. Batch/offline sync endpoint + `client_reading_id` dedupe; (optional) firmware LittleFS buffer.
7. Tests for each feature in `tests/`, update README, tell the frontend what changed (new routes and events).

Estimated new dependencies: `qrcode` only.
