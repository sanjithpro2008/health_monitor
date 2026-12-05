import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, Clock, Users } from 'lucide-react';
import AlertsPanel from '@/components/AlertsPanel';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { formatDateTime } from '@/lib/format';
import { callNextToken, listPatientEcg, listPatientReadings, listQueue, updateQueueStatus } from '@/services/api';
import * as care from '@/services/careApi';
import { socket } from '@/services/socketClient';
import {
  tokenLabel,
  type Consultation,
  type DoctorOverview,
  type DoctorPatient,
  type EcgSample,
  type QueueToken,
  type Referral,
  type SensorPacket,
  type StoredEcgBatch,
  type VitalReading,
} from '@/types';

const message = (err: unknown) => (err instanceof Error ? err.message : 'Request failed');
const button = 'rounded-lg bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50';

function Overview() {
  const [data, setData] = useState<DoctorOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    care.doctorOverview().then(setData).catch((e) => setError(message(e)));
  }, []);
  useEffect(load, [load]);
  useRealtimeReload(['queue_update', 'alert_created', 'alert_updated', 'referral_created', 'notification'], load, 30000);

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}
      {data ? (
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <StatCard label="Assigned patients" value={data.assigned} icon={<Users className="h-5 w-5" />} />
          <StatCard label="Waiting" value={data.waiting} icon={<Clock className="h-5 w-5" />} tone="teal" />
          <StatCard label="Need urgent attention" value={data.urgent} icon={<AlertTriangle className="h-5 w-5" />} tone="amber" />
          <StatCard label="Completed consultations" value={data.completed_consultations} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" />
        </div>
      ) : (
        !error && <Spinner label="Loading overview" />
      )}
      <AlertsPanel />
    </div>
  );
}

/** Live values come only from the device stream; nothing is generated here. */
function LiveVitals({ patientId }: { patientId: string }) {
  const [packet, setPacket] = useState<SensorPacket | null>(null);
  const [ecg, setEcg] = useState<EcgSample[]>([]);
  useEffect(() => {
    const offSensor = socket.on('sensor_update', (p) => {
      if (p.patient_id === patientId) setPacket(p);
    });
    const offEcg = socket.on('ecg_samples', (p) => {
      if (p.patient_id === patientId) setEcg((prev) => [...prev, ...p.samples].slice(-500));
    });
    return () => {
      offSensor();
      offEcg();
    };
  }, [patientId]);

  return (
    <Card>
      <CardHeader
        title="Live monitoring"
        subtitle={packet ? `Last packet ${new Date(packet.ts ?? Date.now()).toLocaleTimeString()}` : 'Waiting for device data'}
        action={packet?.simulated ? <Badge tone="amber">SIMULATED</Badge> : undefined}
      />
      <div className="grid grid-cols-3 gap-3 px-5 py-4">
        {[
          ['Heart rate', packet?.heart_rate, 'bpm'],
          ['SpO2', packet?.spo2, '%'],
          ['Temperature', packet?.temperature, '°C'],
        ].map(([label, value, unit]) => (
          <div key={label as string}>
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-2xl font-semibold text-navy-950">
              {value ?? '—'} <span className="text-sm font-normal text-slate-500">{unit}</span>
            </p>
          </div>
        ))}
      </div>
      <div className="px-4 pb-4">
        {ecg.length === 0 ? (
          <p className="rounded-lg bg-slate-50 py-8 text-center text-xs text-slate-500">No live ECG signal</p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={ecg}>
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={false} />
              <YAxis domain={['auto', 'auto']} tick={false} width={8} />
              <Line type="linear" dataKey="value" stroke="#0d9488" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}

const EMPTY: care.ConsultationNotes = { symptoms: '', observations: '', diagnosis: '', treatment: '', status: 'consulting' };

function Record({ patient }: { patient: DoctorPatient }) {
  const [readings, setReadings] = useState<VitalReading[]>([]);
  const [ecgRecords, setEcgRecords] = useState<StoredEcgBatch[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [tokenId, setTokenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([
      listPatientReadings(patient.id),
      listPatientEcg(patient.id),
      care.listPatientReferrals(patient.id),
      care.listConsultations(patient.id),
      listQueue(),
    ])
      .then(([r, e, f, c, q]) => {
        setReadings(r);
        setEcgRecords(e);
        setReferrals(f);
        setConsultations(c);
        setTokenId(q.find((t) => t.patient_id === patient.id)?.id ?? null);
      })
      .catch((err) => setError(message(err)));
  }, [patient.id]);
  useEffect(load, [load]);
  useRealtimeReload(['queue_update', 'referral_updated'], load, 60000);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editing) await care.updateConsultation(editing, form);
      else await care.createConsultation({ ...form, patient_id: patient.id, queue_token_id: tokenId });
      setForm(EMPTY);
      setEditing(null);
      load();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} onRetry={load} />}
      <Card className="p-5 text-sm text-navy-950">
        <p className="font-semibold">
          {patient.name} ({patient.patient_code})
        </p>
        <p className="text-xs text-slate-600">
          {patient.age ?? '—'} yrs · {patient.gender ?? '—'} · {patient.contact_number ?? 'no contact'}
        </p>
        <p className="mt-2">Medical notes: {patient.medical_notes ?? 'none'}</p>
      </Card>
      <LiveVitals patientId={patient.id} />
      <AlertsPanel patientId={patient.id} />
      <Card>
        <CardHeader title="Health readings and ECG records" />
        <ul className="max-h-56 overflow-auto px-5 py-3 text-xs text-slate-700">
          {readings.length === 0 && <li>No saved readings.</li>}
          {readings.map((r) => (
            <li key={r.id}>
              {formatDateTime(r.created_at)}: {r.heart_rate ?? '—'} bpm, {r.spo2 ?? '—'} %, {r.temperature ?? '—'} °C ({r.source})
            </li>
          ))}
        </ul>
        {ecgRecords.map((b, i) => (
          <div key={i} className="border-t border-slate-100 px-5 py-2">
            <p className="text-xs text-slate-500">
              ECG {b.captured_at ? formatDateTime(b.captured_at) : ''} {b.simulated ? '(simulated)' : ''}
            </p>
            <ResponsiveContainer width="100%" height={70}>
              <LineChart data={b.samples.map((value, t) => ({ t, value }))}>
                <YAxis hide domain={['auto', 'auto']} />
                <Line dataKey="value" stroke="#0d9488" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ))}
      </Card>
      <Card>
        <CardHeader title="Referrals" />
        <ul className="px-5 py-3 text-xs text-slate-700">
          {referrals.length === 0 && <li>No referrals.</li>}
          {referrals.map((r) => (
            <li key={r.id}>
              {r.referral_code} · {r.urgency} · {r.status} · {r.reason}
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardHeader title={editing ? 'Edit consultation' : 'New consultation'} subtitle={tokenId ? 'Linked to the active queue token' : 'No active queue token'} />
        <form onSubmit={save} className="space-y-3 px-5 py-4">
          {(['symptoms', 'observations', 'diagnosis', 'treatment'] as const).map((key) => (
            <label key={key} className="block text-xs font-medium capitalize text-navy-900">
              {key}
              <textarea
                rows={2}
                value={form[key] ?? ''}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
              />
            </label>
          ))}
          <div className="flex gap-2">
            <select
              aria-label="Consultation status"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as Consultation['status'] })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="consulting">Consulting</option>
              <option value="completed">Completed</option>
            </select>
            <button className={button} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {consultations.map((c) => (
            <li key={c.id} className="px-5 py-3 text-xs text-slate-700">
              <p className="font-medium text-navy-950">
                {formatDateTime(c.created_at)} · {c.status}
              </p>
              <p>Symptoms: {c.symptoms || '—'}</p>
              <p>Observations: {c.observations || '—'}</p>
              <p>Diagnosis: {c.diagnosis || '—'}</p>
              <p>Treatment: {c.treatment || '—'}</p>
              <button
                className="mt-1 font-medium text-teal-700 underline"
                onClick={() => {
                  setEditing(c.id);
                  setForm({ symptoms: c.symptoms, observations: c.observations, diagnosis: c.diagnosis, treatment: c.treatment, status: c.status });
                }}
              >
                Edit
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Patients() {
  const [patients, setPatients] = useState<DoctorPatient[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    care.doctorPatients().then(setPatients).catch((e) => setError(message(e)));
  }, []);
  useEffect(load, [load]);
  useRealtimeReload(['notification', 'queue_update', 'referral_created'], load, 30000);
  const patient = patients?.find((p) => p.id === selected);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!patients) return <Spinner label="Loading patients" />;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="h-fit">
        <CardHeader title="My patients" subtitle="Assigned to you or referred to your hospital" />
        {patients.length === 0 && <EmptyState title="No patients yet" />}
        <ul className="divide-y divide-slate-100">
          {patients.map((p) => (
            <li key={p.id}>
              <button className={`flex w-full justify-between px-5 py-3 text-left text-sm ${p.id === selected ? 'bg-teal-50' : ''}`} onClick={() => setSelected(p.id)}>
                <span className="text-navy-950">{p.name}</span>
                {p.urgent && <Badge tone="red">urgent</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="lg:col-span-2">{patient ? <Record key={patient.id} patient={patient} /> : <EmptyState title="Select a patient" />}</div>
    </div>
  );
}

function Queue() {
  const [queue, setQueue] = useState<QueueToken[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    listQueue().then(setQueue).catch((e) => setError(message(e)));
  }, []);
  useEffect(load, [load]);
  useRealtimeReload(['queue_update'], load, 30000);
  const run = (work: Promise<unknown>) => {
    setError(null);
    work.then(load).catch((e) => setError(message(e)));
  };

  return (
    <Card>
      <CardHeader title="Hospital queue" action={<button className={button} onClick={() => run(callNextToken())}>Call next</button>} />
      {error && <ErrorState message={error} onRetry={load} />}
      {!queue ? (
        <Spinner label="Loading queue" />
      ) : queue.length === 0 ? (
        <EmptyState title="Queue is empty" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {queue.map((t) => (
            <li key={t.id} className="flex items-center justify-between px-5 py-3 text-sm">
              <span className="text-navy-950">
                {tokenLabel(t.token_number)} · {t.patient_name}
              </span>
              <span className="flex items-center gap-2">
                {t.priority === 'priority' && <Badge tone="amber">priority</Badge>}
                <Badge tone={t.status === 'attending' ? 'green' : 'slate'}>{t.status === 'attending' ? 'consulting' : t.status}</Badge>
                {t.status === 'waiting' ? (
                  <button className="text-xs font-medium text-teal-700 underline" onClick={() => run(updateQueueStatus(t.id, 'attending'))}>
                    Consulting
                  </button>
                ) : (
                  <button className="text-xs font-medium text-teal-700 underline" onClick={() => run(updateQueueStatus(t.id, 'completed'))}>
                    Completed
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function DoctorPage({ tab }: { tab: 'overview' | 'patients' | 'queue' }) {
  if (tab === 'patients') return <Patients />;
  if (tab === 'queue') return <Queue />;
  return <Overview />;
}
