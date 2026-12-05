/**
 * Hardware-free test client. Posts SYNTHETIC telemetry and ECG batches to the backend.
 * Every packet carries "simulated": true so it is stored as source "demonstration" and flagged
 * in WebSocket events - it is never passed off as a real device reading.
 *
 * Usage:
 *   npm run simulate -- --patient P001
 *   npm run simulate -- --url http://192.168.1.50:5000 --device RURALCARE-SIM-01 --patient RC-0001
 *   npm run simulate -- --leadoff      (simulates detached ECG electrodes)
 */

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}

const BASE = arg('url', 'http://localhost:5000').replace(/\/$/, '');
const DEVICE_ID = arg('device', 'RURALCARE-SIM-01');
const PATIENT_ID = arg('patient', '');
const API_KEY = arg('key', process.env.DEVICE_API_KEY ?? '');
const LEAD_OFF = process.argv.includes('--leadoff');

const SAMPLE_RATE = 250;
const BATCH_SIZE = 50;
const BATCH_MS = (BATCH_SIZE / SAMPLE_RATE) * 1000; // 200 ms

const startedAt = Date.now();
let sequence = 0;
let sampleIndex = 0;

async function post(path: string, body: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(API_KEY ? { 'x-api-key': API_KEY } : {}) },
    body: JSON.stringify({ deviceId: DEVICE_ID, ...(PATIENT_ID ? { patientId: PATIENT_ID } : {}), ...body, simulated: true }),
  });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

/** Crude synthetic ECG-like waveform (not a real physiological model). */
function ecgValue(n: number): number {
  const beatSamples = Math.round(SAMPLE_RATE * 0.83); // ~72 bpm
  const phase = n % beatSamples;
  let v = 2048 + (Math.random() - 0.5) * 14;
  if (phase > 20 && phase < 40) v += 160 * Math.sin(((phase - 20) / 20) * Math.PI) * 0.5; // P
  if (phase >= 50 && phase < 54) v -= 120; // Q
  if (phase >= 54 && phase < 60) v += 1100 * Math.sin(((phase - 54) / 6) * Math.PI); // R
  if (phase >= 60 && phase < 64) v -= 220; // S
  if (phase > 100 && phase < 140) v += 320 * Math.sin(((phase - 100) / 40) * Math.PI); // T
  return Math.max(0, Math.min(4095, Math.round(v)));
}

async function sendTelemetry(): Promise<void> {
  const t = (Date.now() - startedAt) / 1000;
  const result = await post('/api/device/telemetry', {
    heartRate: Math.round(72 + 4 * Math.sin(t / 5)),
    spo2: Math.round(97 + Math.sin(t / 7)),
    temperature: Number((36.6 + 0.1 * Math.sin(t / 11)).toFixed(1)),
    heartRateValid: true,
    spo2Valid: true,
    temperatureValid: true,
    fingerPresent: true,
    leadOffPlus: LEAD_OFF,
    leadOffMinus: LEAD_OFF,
    wifiSsid: 'simulator',
    firmware: 'simulator',
    sensors: { max30102: 'ok', ad8232: LEAD_OFF ? 'warning' : 'ok', ds18b20: 'ok' },
  });
  console.log('telemetry', JSON.stringify(result));
}

async function sendEcg(): Promise<void> {
  const samples: number[] = [];
  for (let i = 0; i < BATCH_SIZE; i++) samples.push(LEAD_OFF ? 2048 : ecgValue(sampleIndex++));
  sequence += 1;
  await post('/api/device/ecg', {
    sampleRate: SAMPLE_RATE,
    sequence,
    leadOff: LEAD_OFF,
    leadOffPlus: LEAD_OFF,
    leadOffMinus: LEAD_OFF,
    samples,
  });
  if (sequence % 25 === 0) console.log(`ecg batches sent: ${sequence}`);
}

function loop(fn: () => Promise<void>, everyMs: number): void {
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    fn()
      .catch((err) => console.error(String(err.message ?? err)))
      .finally(() => {
        busy = false;
      });
  }, everyMs);
}

console.log(`Simulating ${DEVICE_ID} -> ${BASE} (patient: ${PATIENT_ID || 'device active patient'}, lead-off: ${LEAD_OFF})`);
console.log('All data is synthetic and flagged "simulated". Press Ctrl+C to stop.');
loop(sendTelemetry, 1000);
loop(sendEcg, BATCH_MS);
