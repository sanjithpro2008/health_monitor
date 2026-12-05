# RuralCare – Smart Rural Healthcare System (Frontend)

A React + Vite + TypeScript frontend for a smart rural healthcare platform, built around three hackathon problem statements:

- **HC02** – Affordable vital-sign monitoring for rural clinics (ESP32 + MAX30102, DS18B20, AD8232).
- **HC18** – Hospitals receive no patient data before ambulance arrival.
- **HC21** – Hospital queues are crowded and congested.

## Features

| Page | Purpose |
| --- | --- |
| **Dashboard** | Totals for registered patients, queue, monitoring sessions, incoming ambulances, latest HR/SpO2/temperature, queue overview, recent activity. |
| **Patient Monitoring** | Live heart rate, SpO2, temperature and a scrolling real-time ECG waveform driven by timestamped backend samples, with AD8232 lead-off (LO+/LO-) and signal-quality indicators. Includes start/stop, save measurement and patient history. |
| **Patient Registration** | Validated registration form with auto-generated patient IDs (`RC-0001`…). |
| **Ambulance & Incoming** | Incoming transfer cards with sending clinic, ambulance ID, ETA, latest vitals, ECG availability, emergency notes, plus acknowledge / mark-arrived actions. |
| **Queue Management** | Auto-numbered token generation, waiting/attending lists, call-next, complete, waiting durations, search and queue statistics. Priority changes are manual staff triage actions (no automated diagnosis from sensor data). |
| **Device Management** | ESP32 connection state, sensor statuses, Wi-Fi info, last communication time and the last received sensor packet. |

### Data modes

The app has two data paths:

1. **Supabase persistence (default)** – patients, queue tokens, ambulance transfers, saved readings and device records are stored in the bundled Supabase database. All non-sensor data (registration, queue, ambulance workflow, saved measurements) is fully functional out of the box.
2. **Custom backend / ESP32 gateway** – set `VITE_API_BASE_URL` and `VITE_WS_URL` in `.env` (see `.env.example`) and the app switches to the REST contract (`/api/patients`, `/api/queue`, `/api/ambulance`, `/api/readings`, `/api/devices`) plus WebSocket events (`sensor_update`, `ecg_samples`, `device_status`, `ambulance_patient`, `queue_update`) with automatic reconnection and exponential backoff.

**Live sensor readings are never simulated.** When no device gateway is connected, the live monitoring page shows an explicit warning instead of fake data. A clearly-labelled "Start (demo data)" button generates a synthetic, marked-as-demonstration trace for showcasing the UI.

## Run locally

```bash
npm install
npm run dev
```

Then open the printed local URL. To point at a real backend, copy `.env.example` to `.env` and set:

```
VITE_API_BASE_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000/ws
```

## Build

```bash
npm run build
npm run preview
```

## Project structure

```
src/
  components/   Shared UI (app shell with sidebar, cards, badges, states)
  pages/        Dashboard, Monitoring, Register, Ambulance, Queue, Devices
  services/     api.ts (REST + Supabase data layer), socketClient.ts (WS)
  lib/          Supabase client
  types/        Shared domain types
  config.ts     Env-driven configuration
```

The backend (REST API + WebSocket gateway that bridges ESP32 devices) is developed separately and is expected to implement the endpoint/event contract listed above.
