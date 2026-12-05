# RuralCare Backend + ESP32 Integration

Backend (Node.js · Express · TypeScript · SQLite · WebSocket) and ESP32 firmware for the
**RuralCare – Smart Rural Healthcare System** hackathon project.

| Problem | What this covers |
|---|---|
| HC02 | Low-cost clinic vitals: heart rate, estimated SpO2, contact temperature, raw ECG from an ESP32 |
| HC18 | Clinics / ambulances send patient information to the hospital before arrival |
| HC21 | Hospital queue (tokens, call next, priority set by staff) |

> **Prototype only.** All readings are experimental. This is not a medical device, makes no
> diagnosis, and never assigns clinical priority from sensor values - staff decide triage.
> Synthetic data from the simulator is always labelled `simulated: true`.

```
ESP32 --HTTP POST--> Express REST API --> SQLite
                          |
                          +--> WebSocket /ws --> Bolt frontend (React + Vite)
```

## Folder structure

```
backend/
  src/
    config/        env + logger
    controllers/   request handlers
    routes/        all REST routes
    services/      patients, measurements, telemetry, ECG, queue, ambulance, devices
    middleware/    validation, device API key, errors, request log
    database/      SQLite schema (created automatically)
    websocket/     WebSocket hub (/ws)
    types/         domain types + zod schemas
    app.ts         Express app      server.ts   entry point
  esp32/           Arduino firmware (config.h is the only file you edit)
  scripts/         simulate-device.ts (hardware-free test client)
  tests/           health + API tests (node:test)
```

## 1. Setup (step by step)

1. **Install Node.js 20+** from <https://nodejs.org> (LTS). Check with `node -v`.
2. **Install dependencies**
   ```bash
   cd backend
   npm install
   ```
3. **Configure environment**
   ```bash
   copy .env.example .env      # Windows   (macOS/Linux: cp .env.example .env)
   ```
   Defaults work as-is (port `5000`, any CORS origin). Optional: set `DEVICE_API_KEY` and the same value
   in `esp32/config.h` (`API_KEY`).
4. **Start the backend**
   ```bash
   npm run dev          # auto-reload, development
   # or: npm run build && npm start
   ```
   The start-up log prints your LAN address(es), e.g.
   `Put one of these in esp32/config.h as BACKEND_HOST: 192.168.1.42`.
5. **Find the laptop's IPv4 address** (if you need it again): Windows `ipconfig` → *IPv4 Address*
   of the Wi-Fi adapter; macOS `ipconfig getifaddr en0`; Linux `hostname -I`.
   Allow Node.js through the Windows firewall for **private networks**, or the ESP32 cannot connect.
6. **ESP32 Wi-Fi credentials** → `esp32/config.h`: `WIFI_SSID`, `WIFI_PASSWORD`.
7. **Backend IP and port** → `esp32/config.h`: `BACKEND_HOST` (laptop IPv4), `BACKEND_PORT` (5000).
   The address is defined once there and nowhere else.
8. **Upload the firmware** (see section 4).
9. **Connect the Bolt frontend** - in the frontend `.env`:
   ```
   VITE_API_BASE_URL=http://<laptop-ip>:5000
   VITE_WS_URL=ws://<laptop-ip>:5000/ws
   ```
   (`http://localhost:5000` / `ws://localhost:5000/ws` when the browser runs on the same laptop.)
10. **Test live data** - see sections 2 and 3.

## 2. Testing without hardware

```bash
npm test                 # health check + full API test suite (temporary database)
npm run typecheck        # TypeScript check
```

Live simulation (synthetic data, clearly flagged `simulated`):

```bash
npm run dev                                   # terminal 1
npm run simulate -- --patient P001            # terminal 2
npm run simulate -- --leadoff                 # variant: detached electrodes
```

### Example requests

```bash
# health
curl http://localhost:5000/api/health

# register a patient with a custom code (the ESP32 can then send "P001")
curl -X POST http://localhost:5000/api/patients -H "Content-Type: application/json" \
  -d '{"name":"Asha Devi","age":54,"gender":"Female","patient_code":"P001"}'

# telemetry (what the ESP32 sends)
curl -X POST http://localhost:5000/api/device/telemetry -H "Content-Type: application/json" \
  -d '{"deviceId":"RURALCARE-ESP32-01","patientId":"P001","heartRate":72,"spo2":98,"temperature":36.6,
       "heartRateValid":true,"spo2Valid":true,"temperatureValid":true}'

# ECG batch
curl -X POST http://localhost:5000/api/device/ecg -H "Content-Type: application/json" \
  -d '{"deviceId":"RURALCARE-ESP32-01","patientId":"P001","sampleRate":250,"sequence":1,
       "leadOff":false,"samples":[2048,2050,2055,2049]}'

curl http://localhost:5000/api/patients/P001/history
curl http://localhost:5000/api/device/status

# queue
curl -X POST http://localhost:5000/api/queue -H "Content-Type: application/json" -d '{"patient_id":"P001"}'
curl -X POST http://localhost:5000/api/queue/next -H "Content-Type: application/json" -d '{"complete_current":true}'

# incoming ambulance patient
curl -X POST http://localhost:5000/api/ambulance/incoming -H "Content-Type: application/json" \
  -d '{"patient_name":"Ravi K","age":61,"sending_clinic":"Village clinic 3","eta_minutes":20,"heart_rate":110}'
```

Windows PowerShell: use `curl.exe` (not `curl`) and put the JSON in a file: `curl.exe -X POST <url> -H "Content-Type: application/json" -d "@body.json"`.
Or `Invoke-RestMethod -Method Post -Uri <url> -ContentType application/json -Body (Get-Content body.json -Raw)`.

## 3. Verify live WebSocket updates

- Browser console (any page):
  ```js
  const ws = new WebSocket('ws://localhost:5000/ws');
  ws.onmessage = (m) => console.log(JSON.parse(m.data));
  ```
  then run the simulator or a curl above - `sensor_update`, `ecg_samples`, `device_status` appear.
- Or `npx wscat -c ws://localhost:5000/ws`.
- `GET /api/health` shows `websocket.clients`.

## 4. Connecting the real ESP32

**Libraries** (Arduino IDE → Library Manager): *Adafruit SSD1306*, *Adafruit GFX*, *ArduinoJson* (**7.x**),
*OneWire*, *DallasTemperature*, *SparkFun MAX3010x Pulse and Proximity Sensor Library*.
Board: *ESP32 Dev Module* (Espressif ESP32 core).

The Arduino IDE needs the folder name to match the sketch: copy `backend/esp32` to a folder named
`ruralcare_esp32` (or open it with PlatformIO / arduino-cli), edit `config.h`, upload.

**Wiring (exact pin map, unchanged):**

| Part | Pins |
|---|---|
| MAX30102 | VIN→3.3V, GND→GND, SDA→GPIO21, SCL→GPIO22 |
| OLED | VCC→3.3V, GND→GND, SDA→GPIO21, SCL→GPIO22 (shared I2C bus) |
| DS18B20 | VDD→3.3V, GND→GND, DATA→GPIO4, 4.7 kΩ between DATA and 3.3V |
| AD8232 | 3.3V, GND, OUTPUT→GPIO34 (ADC1), LO+→GPIO35, LO-→GPIO39, SDN unconnected |
| Buttons (INPUT_PULLUP, other leg to GND) | GPIO32 generate token · GPIO33 next patient · GPIO27 acknowledge |
| Buzzer | signal→GPIO26 (transistor driver if it draws more than ~12 mA) |
| LEDs | GPIO16 → 220 Ω → red anode · GPIO17 → 220 Ω → green anode · cathodes → GND |

GPIO34/35/39 are input-only ADC1/input pins: ADC1 keeps working while Wi-Fi is on.

**Firmware behaviour**
- Sensor sampling, ECG sampling (250 Hz, fixed RTOS tick, own task) and networking (own task, core 0)
  are separate - HTTP requests or Wi-Fi reconnects never block sampling.
- ECG goes out in batches of 50 samples (`ECG_BATCH_SIZE`, 25-50 recommended) with sequence numbers and lead-off flags.
- Telemetry once per second. Invalid / out-of-range values are sent as `null` with `*Valid:false`.
- Wi-Fi and backend reconnect automatically. During an outage the ESP32 keeps up to ~8 s of ECG and ~30 s of
  vitals in RAM (oldest dropped first). Replayed data is marked old by the backend (`capturedAtMs`/`sentAtMs`)
  and is stored but not broadcast as live.
- Buttons: token → new queue token for the device's active patient; next → calls the next waiting patient and
  completes the current one; acknowledge → acknowledges the oldest incoming ambulance patient. The reply is shown on the OLED.
- LEDs: green = Wi-Fi + backend OK; red = no connection / sensor error / blinking when ECG electrodes are off.

**Which patient do readings belong to?** Either set `PATIENT_ID` in `config.h` (must be a registered patient code,
e.g. `P001` - unknown IDs are reported in `warnings` and not saved), or leave it empty and let staff choose in the
dashboard (`PUT /api/device/active-patient`).

## 5. API reference

All bodies are JSON. Errors: `{ "error": "ValidationError", "message": "heartRate: ..." }`.
Both the brief's routes and the routes the Bolt frontend calls are served.

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Backend health, DB status, WebSocket clients, device counts |
| `POST /api/device/telemetry` | ESP32 vitals (see example above; extras: `fingerPresent`, `leadOffPlus/Minus`, `sensors`, `capturedAtMs`, `sentAtMs`, `simulated`) |
| `POST /api/device/ecg` | ECG batch: `sampleRate`, `sequence`, `leadOff`, `samples` (0-4095, max 500) |
| `POST /api/device/button` | ESP32 buttons: `{deviceId, action: generate_token \| next_patient \| acknowledge}` |
| `GET /api/device/status` | `{connected, devices[]}` with sensor status |
| `GET /api/devices` | Device array (frontend) |
| `PUT /api/device/active-patient` | `{deviceId, patientId}` - patient the ESP32 is measuring |
| `GET/POST /api/patients` | List (`?search=`) / register (`name` required, optional `patient_code`) |
| `GET /api/patients/next-code` | Next auto code (`"RC-0001"`) |
| `GET /api/patients/:id` | Patient by id or code |
| `GET /api/patients/:id/history` (alias `/readings`) | Saved measurements, newest first (`?limit=`) |
| `GET /api/patients/:id/ecg` | Stored ECG batches |
| `GET/POST /api/readings` | Recent readings / manual reading |
| `GET /api/queue` | Waiting + attending tokens (priority first) |
| `POST /api/queue` | Create token `{patient_id?, patient_name?, priority?, token_number?}` |
| `PATCH /api/queue/:id` | `{status?, priority?}` (`waiting` \| `attending` \| `completed`, `normal` \| `priority`) |
| `PUT /api/queue/:id/status`, `PUT /api/queue/:id/priority` | Frontend variants |
| `POST /api/queue/next` | Call next patient `{complete_current?}` |
| `GET /api/queue/stats`, `GET /api/queue/next-token` | Counters / next token number |
| `GET/POST /api/ambulance/incoming` (alias `/api/ambulance`) | List / register incoming patient |
| `PATCH /api/ambulance/incoming/:id` (alias `PUT /api/ambulance/:id/status`) | `{arrival_status: incoming \| acknowledged \| arrived}` |

Valid ranges (outside → treated as invalid, never stored as a measurement): heart rate 25-250 bpm, SpO2 50-100 %, temperature 25-45 °C.

## 6. WebSocket events

`ws://<backend-ip>:5000/ws` - envelope `{ "event", "payload", "data", "ts" }` (`data` is a copy of `payload`).
Payloads carry snake_case fields (frontend) plus camelCase aliases (project brief).

| Event | Payload |
|---|---|
| `sensor_update` | `device_id, patient_id, ts, heart_rate, spo2, temperature, *_valid, finger_present, lead_off_plus/minus, simulated` (+ `heartRate`, `temperatureC`, `patientId`) |
| `ecg_samples` | `device_id, patient_id, samples:[{t,value}], sample_rate, sequence, lead_off, lead_off_plus/minus, simulated` |
| `device_status` | Device object (connection, wifi, sensor states). Sent on connect, on change and every ~5 s; `is_connected:false` after 10 s silence |
| `ambulance_patient` | Full ambulance record (on create and every status change) |
| `queue_update` | `{ action: created \| called \| completed \| status_changed \| priority_changed \| updated, token }` |

New clients also receive a `hello` event and the current `device_status` of each device.
**Reconnection contract for the frontend:** reconnect with exponential backoff (1 s → 30 s) and re-fetch
`/api/queue` and `/api/ambulance/incoming` after reconnecting, so nothing missed while offline is lost. The Bolt
`socketClient.ts` already reconnects with this backoff; re-fetching on reconnect is up to the page code.
Invalid readings arrive as `null` with `*_valid:false`; the backend never invents values when hardware is disconnected.

## 7. Safety

- Use **battery-powered** operation for ECG tests. Never connect a person wearing electrodes to a USB- or mains-connected
  computer through this non-isolated prototype.
- Keep all GPIO inputs within 3.3 V. Check each module's supply voltage (some AD8232 / MAX30102 breakouts differ).
- Treat every value as experimental; SpO2 is an estimate from the Maxim reference algorithm.

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| ESP32 shows `B:--` | Wrong `BACKEND_HOST`, laptop firewall, different Wi-Fi networks, backend not running |
| `401 Missing or invalid x-api-key` | `API_KEY` in `config.h` must equal `DEVICE_API_KEY` in `.env` |
| Readings arrive but nothing is saved | Look at `warnings` in the response: no patient assigned / patient not registered |
| `MAX30102 NOT found` | SDA/SCL on 21/22, 3.3 V, I2C address 0x57 (OLED is 0x3C) |
| Temp shows `--` | Sensor reads below 25 °C (not in contact) or the 4.7 kΩ pull-up is missing |
| Browser blocked by CORS | Set `CORS_ORIGINS` in `.env` to the frontend origin (or keep `*` on a LAN) |
