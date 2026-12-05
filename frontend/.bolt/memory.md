# Project memory

## Product intent & audience

- **RuralCare** — Smart Rural Healthcare web app (frontend-only build; backend developed separately by another dev).
- Combines three hackathon problems: HC02 (affordable rural vital-sign monitoring), HC18 (pre-arrival patient data to hospitals via ambulance), HC21 (hospital queue congestion).
- Audience: rural clinic staff and hospital staff (reception/triage/monitoring roles).

## Brand personality & voice

- Professional, clinical, trustworthy — should look like a real hospital monitoring platform, not a prototype.
- Data integrity emphasis: demo/synthetic data must always be clearly labeled; never present mock readings as real sensor readings.

## Visual design & UX direction

- Clean, modern medical UI: white/light background, navy blue + teal + subtle green accents.
- Clear typography, rounded cards, subtle shadows; sidebar navigation; responsive desktop + mobile.
- Avoid excessive gradients, unnecessary animations, overcrowded layouts.
- Recharts for professional charts; real-time scrolling ECG line chart with lead-off/signal-quality indicators.
- Loading states, error handling, and demo-data banners on all data-driven views.

## Decisions, constraints & rationale

- Stack: Vite + React + TypeScript + Tailwind + lucide-react icons + Recharts; WebSocket client for real-time updates.
- Config via `VITE_API_BASE_URL` / `VITE_WS_URL` (defaults http://localhost:5000, ws://localhost:5000/ws); no hardcoded sensor values in live components.
- WebSocket events handled: `sensor_update`, `ecg_samples`, `device_status`, `ambulance_patient`, `queue_update`; auto-reconnect on connection loss.
- Non-sensor data (registrations, queue, transfers, saved measurements) currently persists to a Supabase DB set up during the build; REST/WS gateway swap-in planned via env vars.
- Patient IDs auto-generated (RC-0001, RC-0002…).
- Patient prioritization is manual only via authorized clinical triage — no automatic urgency inference from sensor readings.
- Project structure: `frontend/src/{components,pages,services,hooks,types,assets}`; README documents setup and API contract.
- ECG live mode renders only gateway-arriving data; separate clearly-labeled demo button shows synthetic traces.
- Pages: Dashboard, Patient Monitoring, Registration, Ambulance & Incoming, Queue Management, Device Management — all sidebar-reachable and functional.

## Open questions & assumptions

- Backend API contract details assumed per agreed spec; exact endpoints not invented — pending backend dev's implementation.
- Assumed single-tenant, no auth/sign-in for now; roles/authorization for triage prioritization not yet designed.
- ESP32 gateway integration not yet connected; real device data path untested end-to-end.
- Whether Supabase stays long-term or is fully replaced by the backend REST API is unresolved.