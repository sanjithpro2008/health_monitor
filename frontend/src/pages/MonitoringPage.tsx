import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity,
  AlertTriangle,
  HeartPulse,
  History,
  Play,
  Save,
  Square,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import { Badge, Card, CardHeader, DemoBanner, ErrorState } from '@/components/ui';
import { socket } from '@/services/socketClient';
import { getPatient, listDevices, listPatientReadings, listPatients, saveVitalReading, setActivePatient } from '@/services/api';
import { usingRestBackend } from '@/config';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { timeAgo } from '@/lib/format';
import type { DeviceInfo, EcgSample, Patient, VitalReading } from '@/types';

const ECG_WINDOW = 400;

interface LiveVitals {
  heartRate: number | null;
  spo2: number | null;
  temperature: number | null;
  leadOff: boolean | null;
  lastUpdate: number | null;
}

const EMPTY_VITALS: LiveVitals = { heartRate: null, spo2: null, temperature: null, leadOff: null, lastUpdate: null };

export default function MonitoringPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [patient, setPatient] = useState<Patient | null>(null);
  const [history, setHistory] = useState<VitalReading[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [vitals, setVitals] = useState<LiveVitals>(EMPTY_VITALS);
  const [ecg, setEcg] = useState<EcgSample[]>([]);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [loadError, setLoadError] = useState<string | null>(null);
  const startedAt = useRef<number | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [ticks, tick] = useState(0);
  const device = devices.find((d) => d.is_connected) ?? devices[0] ?? null;

  const loadDevices = useCallback(() => {
    listDevices()
      .then(setDevices)
      .catch(() => undefined);
  }, []);
  useEffect(loadDevices, [loadDevices]);
  useRealtimeReload(['device_status'], loadDevices, 15000);
  // Re-evaluate "waiting for data" / stale-signal states without needing a new packet.
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 3000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    listPatients()
      .then((rows) => {
        setPatients(rows);
        if (rows.length > 0) setSelectedId((cur) => cur || rows[0].id);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Failed to load patients'));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setPatient(null);
    setHistory([]);
    getPatient(selectedId)
      .then(setPatient)
      .catch(() => setLoadError('Failed to load patient details'));
  }, [selectedId]);

  const deviceId = device?.device_id ?? null;
  const stopAll = useCallback(() => {
    if (deviceId) setActivePatient(deviceId, null).catch(() => undefined);
    setMonitoring(false);
    setDemoMode(false);
    setVitals(EMPTY_VITALS);
    setEcg([]);
    startedAt.current = null;
  }, [deviceId]);

  // Real device stream
  useEffect(() => {
    if (!monitoring || demoMode) return;
    const offSensor = socket.on('sensor_update', (p) => {
      // Ignore packets the backend has tagged for a different patient.
      if (p.patient_id && patient && p.patient_id !== patient.id) return;
      setVitals({
        heartRate: p.heart_rate ?? null,
        spo2: p.spo2 ?? null,
        temperature: p.temperature ?? null,
        leadOff: (p.lead_off_plus ?? false) || (p.lead_off_minus ?? false) || null,
        lastUpdate: Date.now(),
      });
    });
    const offEcg = socket.on('ecg_samples', (p) => {
      if (p.patient_id && patient && p.patient_id !== patient.id) return;
      setEcg((prev) => {
        const next = [...prev, ...p.samples];
        return next.length > ECG_WINDOW ? next.slice(next.length - ECG_WINDOW) : next;
      });
    });
    return () => {
      offSensor();
      offEcg();
    };
  }, [monitoring, demoMode, patient]);

  // Clearly-labelled demonstration stream (synthetic, never presented as device data)
  useEffect(() => {
    if (!monitoring || !demoMode) return;
    const id = setInterval(() => {
      const t = Date.now();
      setEcg((prev) => {
        const phase = (t % 1000) / 1000;
        const qrs = phase > 0.4 && phase < 0.46 ? Math.sin(((phase - 0.4) / 0.06) * Math.PI) : 0;
        const beat = Math.sin((t / 1000) * 2 * Math.PI * 1.2) * 0.15 + qrs;
        const sample: EcgSample = { t, value: Number(beat.toFixed(3)) };
        const next = [...prev, sample];
        return next.length > ECG_WINDOW ? next.slice(next.length - ECG_WINDOW) : next;
      });
      setVitals((v) => ({
        heartRate: 72 + Math.round(Math.sin(t / 5000) * 4),
        spo2: 97,
        temperature: Number((36.8 + Math.sin(t / 10000) * 0.2).toFixed(1)),
        leadOff: false,
        lastUpdate: t,
      }));
    }, 40);
    return () => clearInterval(id);
  }, [monitoring, demoMode]);

  const start = (demo: boolean) => {
    setEcg([]);
    setVitals(EMPTY_VITALS);
    setSaveState('idle');
    setDemoMode(demo);
    setMonitoring(true);
    startedAt.current = Date.now();
    if (!demo) {
      socket.connect();
      // Tell the backend which patient the ESP32 readings belong to.
      if (deviceId && patient) setActivePatient(deviceId, patient.id).catch(() => setLoadError('Could not link the device to this patient.'));
    }
  };

  const save = async () => {
    if (!patient) return;
    setSaveState('saving');
    try {
      await saveVitalReading({
        patient_id: patient.id,
        heart_rate: vitals.heartRate,
        spo2: vitals.spo2,
        temperature: vitals.temperature,
        source: demoMode ? 'demonstration' : 'device',
        duration_seconds: startedAt.current ? Math.round((Date.now() - startedAt.current) / 1000) : null,
      });
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  const loadHistory = async () => {
    if (!patient) return;
    setShowHistory(true);
    try {
      setHistory(await listPatientReadings(patient.id));
    } catch {
      setHistory([]);
    }
  };

  const signalQuality = useMemo(() => {
    if (!monitoring) return { label: 'Idle', tone: 'slate' as const };
    if (demoMode) return { label: 'Demonstration', tone: 'amber' as const };
    if (!device || !device.is_connected) return { label: 'Device Disconnected', tone: 'red' as const };
    if (vitals.lastUpdate && Date.now() - vitals.lastUpdate > 10000)
      return { label: 'Waiting for data', tone: 'amber' as const };
    if (vitals.leadOff) return { label: 'Lead off (LO+/LO-)', tone: 'red' as const };
    if (vitals.lastUpdate) return { label: 'Signal OK', tone: 'green' as const };
    return { label: 'Waiting for data', tone: 'amber' as const };
  }, [monitoring, demoMode, vitals.leadOff, vitals.lastUpdate, device, ticks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <label htmlFor="patient-select" className="text-sm font-medium text-navy-900">
            Patient
          </label>
          <select
            id="patient-select"
            value={selectedId}
            onChange={(e) => {
              stopAll();
              setSelectedId(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 focus:border-teal-500 focus:outline-none"
          >
            {patients.length === 0 && <option value="">No registered patients</option>}
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.patient_code})
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!monitoring ? (
            <>
              <button
                onClick={() => start(false)}
                disabled={!patient}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-4 w-4" /> Start monitoring
              </button>
              <button
                onClick={() => start(true)}
                disabled={!patient}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                <Play className="h-4 w-4" /> Start (demo data)
              </button>
            </>
          ) : (
            <button
              onClick={stopAll}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
            >
              <Square className="h-4 w-4" /> Stop monitoring
            </button>
          )}
          <button
            onClick={save}
            disabled={!monitoring || saveState === 'saving'}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saveState === 'saving' ? 'Saving…' : 'Save measurement'}
          </button>
          <button
            onClick={loadHistory}
            disabled={!patient}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50 disabled:opacity-50"
          >
            <History className="h-4 w-4" /> View history
          </button>
        </div>
      </div>

      {saveState === 'saved' && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          Measurement saved to patient history.
        </div>
      )}
      {saveState === 'error' && <ErrorState message="Could not save the measurement." onRetry={save} />}
      {loadError && <ErrorState message={loadError} />}
      {demoMode && monitoring && (
        <DemoBanner label="The waveforms and numbers on this screen are synthetic demonstration data for the prototype, NOT readings from a real MAX30102 / DS18B20 / AD8232 device." />
      )}
      {monitoring && !demoMode && !usingRestBackend && (
        <DemoBanner label="No backend gateway is configured (VITE_API_BASE_URL / VITE_WS_URL), so live device data cannot arrive. Start with demo data or configure the gateway." />
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { label: 'Heart rate', icon: <HeartPulse className="h-5 w-5" />, value: vitals.heartRate, unit: 'bpm', sensor: 'MAX30102' },
          { label: 'SpO2', icon: <Wind className="h-5 w-5" />, value: vitals.spo2, unit: '%', sensor: 'MAX30102' },
          { label: 'Temperature', icon: <Thermometer className="h-5 w-5" />, value: vitals.temperature, unit: '°C', sensor: 'DS18B20' },
        ].map((v) => (
          <Card key={v.label} className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{v.label}</p>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-600">{v.icon}</span>
            </div>
            <p className="mt-3 text-3xl font-semibold tabular-nums text-navy-950">
              {v.value != null ? v.value : '—'}
              <span className="ml-1 text-sm font-normal text-slate-500">{v.unit}</span>
            </p>
            <p className="mt-1 text-[11px] text-slate-400">{v.sensor}</p>
          </Card>
        ))}
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Device status</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-600">
              <Activity className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone={device?.is_connected ? 'green' : 'red'}>
              ESP32: {device ? (device.is_connected ? 'online' : 'offline') : 'none registered'}
            </Badge>
            <Badge tone={signalQuality.tone}>{signalQuality.label}</Badge>
            {device && <Badge tone="slate">Last data {timeAgo(device.last_seen_at)}</Badge>}
            {vitals.lastUpdate && (
              <Badge tone="slate">Updated {new Date(vitals.lastUpdate).toLocaleTimeString()}</Badge>
            )}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">AD8232 ECG lead state</p>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="ECG waveform (AD8232)"
          subtitle={demoMode ? 'Synthetic demonstration trace' : 'Timestamped samples from the backend stream'}
          action={
            <Badge tone={monitoring ? (demoMode ? 'amber' : 'green') : 'slate'}>
              {monitoring ? (demoMode ? 'DEMO' : 'LIVE') : 'STOPPED'}
            </Badge>
          }
        />
        <div className="px-4 py-4">
          {ecg.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-lg bg-slate-50 text-center">
              <AlertTriangle className="h-6 w-6 text-slate-400" />
              <p className="text-sm font-medium text-navy-900">No ECG signal</p>
              <p className="max-w-md text-xs text-slate-500">
                {monitoring
                  ? 'Waiting for ecg_samples events from the device gateway. No simulated trace is shown for the live mode.'
                  : 'Start monitoring to display the waveform.'}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={ecg} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={false} stroke="#94a3b8" />
                <YAxis domain={demoMode ? [-1.2, 1.2] : ['auto', 'auto']} tick={false} width={24} stroke="#94a3b8" />
                <Tooltip formatter={(v) => (demoMode ? `${Number(v).toFixed(2)} (demo)` : `${v} ADC`)} labelFormatter={() => ''} />
                <Line type="linear" dataKey="value" stroke="#0d9488" strokeWidth={1.6} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Patient information" />
          {patient ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-2">
              {[
                ['Patient ID', patient.patient_code],
                ['Name', patient.name],
                ['Age', patient.age ?? '—'],
                ['Gender', patient.gender ?? '—'],
                ['Assigned clinic', patient.assigned_clinic ?? '—'],
                ['Monitoring status', monitoring ? (demoMode ? 'Monitoring (demo data)' : 'Monitoring (device)') : 'Not monitoring'],
                ['Measurement timestamp', vitals.lastUpdate ? new Date(vitals.lastUpdate).toLocaleString() : '—'],
                ['Contact', patient.contact_number ?? '—'],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between gap-4 sm:block">
                  <dt className="text-xs text-slate-500">{k}</dt>
                  <dd className="text-sm font-medium text-navy-950">{v as string}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="px-5 py-8 text-center text-sm text-slate-500">
              {patients.length === 0 ? 'Register a patient first to begin monitoring.' : 'Loading patient…'}
            </div>
          )}
        </Card>

        {showHistory && (
          <Card>
            <CardHeader title="Patient history" subtitle="Saved measurement sessions" />
            {history.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">No saved measurements for this patient.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {history.slice(0, 8).map((h) => (
                  <li key={h.id} className="px-5 py-3">
                    <p className="text-sm tabular-nums text-navy-950">
                      {h.heart_rate ?? '—'} bpm · {h.spo2 ?? '—'}% · {h.temperature ?? '—'}°C
                    </p>
                    <p className="text-xs text-slate-500">
                      {new Date(h.created_at).toLocaleString()} · {h.source}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
