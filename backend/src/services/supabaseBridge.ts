import { logger } from '../config/logger';
import { getSupabase, supabaseConfigured } from '../config/supabase';
import { ecgSchema, telemetrySchema } from '../types/schemas';
import { ingestEcg } from './ecgService';
import { findPatient } from './patientService';
import { ingestTelemetry } from './telemetryService';

/**
 * Bridge: ESP32 -> Supabase tables "vitals" and "ecg_stream" -> this backend -> dashboard.
 *
 * The ESP32 sketch writes straight to Supabase. This poller reads NEW rows with the service_role key and feeds
 * them into the normal telemetry / ECG pipeline, so the dashboard shows the device as connected, its
 * temperature, lead-off state, alerts and the ECG trace.
 *
 * Heart rate and SpO2 are NOT forwarded: this hardware has no MAX30102, so they stay "unavailable".
 */

interface VitalsRow {
  id: number;
  patient_id: string | null;
  device_id: string | null;
  temperature_c: number | null;
  lead_off: boolean | null;
  created_at: string;
}

interface EcgRow {
  id: number;
  patient_id: string | null;
  device_id: string | null;
  sample_rate: number | null;
  sequence: number | null;
  lead_off: boolean | null;
  samples: unknown;
  created_at: string;
}

const POLL_MS = 2_000;
const BATCH = 50;
const DEFAULT_DEVICE = 'RURALCARE_ESP32_01';

let timer: NodeJS.Timeout | null = null;
let polling = false;

function registeredPatientRef(ref: string | null): string | null {
  return ref && findPatient(ref) ? ref : null;
}

function forwardVitals(row: VitalsRow): void {
  const hasTemp = typeof row.temperature_c === 'number' && Number.isFinite(row.temperature_c);
  const leadOff = row.lead_off === true;

  const body = telemetrySchema.parse({
    deviceId: row.device_id || DEFAULT_DEVICE,
    // Use the patient code from the sketch only if registered; otherwise the patient selected for the device.
    patientId: registeredPatientRef(row.patient_id),
    timestamp: row.created_at,
    clientReadingId: `sb-${row.id}`,
    heartRate: null,
    spo2: null,
    temperature: hasTemp ? Math.round((row.temperature_c as number) * 10) / 10 : null,
    heartRateValid: false,
    spo2Valid: false,
    temperatureValid: hasTemp,
    leadOffPlus: leadOff,
    leadOffMinus: leadOff,
    sensors: {
      ds18b20: hasTemp ? 'ok' : 'error',
      ad8232: leadOff ? 'warning' : 'ok',
    },
    simulated: false,
  });

  const result = ingestTelemetry(body);
  if (result.warnings.length) logger.warn(`vitals #${row.id}: ${result.warnings.join('; ')}`);
}

function forwardEcg(row: EcgRow): void {
  const raw = Array.isArray(row.samples) ? row.samples : [];
  const samples = raw
    .map((v) => Math.round(Number(v)))
    .filter((v) => Number.isFinite(v))
    .map((v) => Math.min(4095, Math.max(0, v)))
    .slice(0, 500);
  if (samples.length === 0) return;

  const leadOff = row.lead_off === true;
  const body = ecgSchema.parse({
    deviceId: row.device_id || DEFAULT_DEVICE,
    patientId: registeredPatientRef(row.patient_id),
    sampleRate: row.sample_rate && row.sample_rate >= 10 ? row.sample_rate : 100,
    sequence: Math.max(0, Math.round(Number(row.sequence ?? row.id))),
    leadOff,
    leadOffPlus: leadOff,
    leadOffMinus: leadOff,
    samples,
    simulated: false,
  });
  ingestEcg(body);
}

/** Follows one table: starts after its newest existing row, then forwards every newer row once. */
class TableFollower<T extends { id: number }> {
  private lastId: number | null = null;
  private lastError = '';

  constructor(
    private readonly table: string,
    private readonly handle: (row: T) => void,
  ) {}

  async poll(): Promise<void> {
    try {
      const supabase = getSupabase();

      if (this.lastId === null) {
        const { data, error } = await supabase.from(this.table).select('id').order('id', { ascending: false }).limit(1);
        if (error) throw new Error(error.message);
        this.lastId = data && data.length ? Number((data[0] as { id: number }).id) : 0;
        logger.info(`Supabase bridge following "${this.table}" after row ${this.lastId}`);
        this.lastError = '';
        return;
      }

      const { data, error } = await supabase
        .from(this.table)
        .select('*')
        .gt('id', this.lastId)
        .order('id', { ascending: true })
        .limit(BATCH);
      if (error) throw new Error(error.message);

      for (const row of (data ?? []) as T[]) {
        try {
          this.handle(row);
        } catch (err) {
          logger.error(`Bridge could not process ${this.table} #${row.id}`, err);
        }
        this.lastId = Math.max(this.lastId, Number(row.id));
      }
      this.lastError = '';
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      if (text !== this.lastError) {
        this.lastError = text;
        logger.warn(`Supabase bridge (${this.table}): ${text} (will keep retrying)`);
      }
    }
  }
}

const followers = [
  new TableFollower<VitalsRow>('vitals', forwardVitals),
  new TableFollower<EcgRow>('ecg_stream', forwardEcg),
];

async function pollAll(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    await Promise.all(followers.map((f) => f.poll()));
  } finally {
    polling = false;
  }
}

export function startSupabaseBridge(): void {
  if (timer) return;
  if (process.env.SUPABASE_BRIDGE === 'false') {
    logger.info('Supabase bridge disabled (SUPABASE_BRIDGE=false)');
    return;
  }
  if (!supabaseConfigured) {
    logger.info('Supabase bridge off: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
    return;
  }
  void pollAll();
  timer = setInterval(() => void pollAll(), POLL_MS);
}

export function stopSupabaseBridge(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
