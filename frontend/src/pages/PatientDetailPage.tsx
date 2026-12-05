import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { ArrowLeft } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ArrivalBadge, TransferStatusBadge, VitalsStrip } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE, SOURCE_LABELS, formatDateTime, reading } from '@/lib/format';
import { getPatient, listAmbulanceTransfers, listPatientEcg, listPatientReadings } from '@/services/api';
import { useAuth } from '@/context/AuthContext';
import type { AmbulanceTransfer, Patient, StoredEcgBatch, VitalReading } from '@/types';

/** Full patient profile: personal details, latest readings, ECG, history and transfers. Used by clinic and hospital. */
export default function PatientDetailPage({ backTo }: { backTo: string }) {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [history, setHistory] = useState<VitalReading[]>([]);
  const [ecg, setEcg] = useState<StoredEcgBatch[]>([]);
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const p = await getPatient(id);
      const [h, e, t] = await Promise.all([
        listPatientReadings(p.id).catch(() => [] as VitalReading[]),
        listPatientEcg(p.id, 1).catch(() => [] as StoredEcgBatch[]),
        listAmbulanceTransfers().catch(() => [] as AmbulanceTransfer[]),
      ]);
      setPatient(p);
      setHistory(h);
      setEcg(e);
      setTransfers(t.filter((x) => x.patient_id === p.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patient');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);
  useRealtimeReload(['transfer_status_update', 'ambulance_patient'], load);

  const sortedHistory = useMemo(
    () => [...history].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [history],
  );
  const latest = sortedHistory[0];
  const sortedTransfers = useMemo(
    () => [...transfers].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [transfers],
  );
  const activeTransfer = sortedTransfers[0];
  const ecgBatch = ecg[0];
  const ecgData = useMemo(() => (ecgBatch?.samples ?? []).map((value, i) => ({ i, value })), [ecgBatch]);

  if (loading) return <Spinner label="Loading patient" />;
  if (error || !patient) return <ErrorState message={error ?? 'Patient not found'} onRetry={load} />;

  const details: Array<[string, string]> = [
    ['Patient ID', patient.patient_code],
    ['Full name', patient.name],
    ['Age', patient.age != null ? String(patient.age) : NOT_AVAILABLE],
    ['Gender', patient.gender ?? NOT_AVAILABLE],
    ['Contact number', patient.contact_number ?? NOT_AVAILABLE],
    ['Emergency contact', patient.emergency_contact ?? NOT_AVAILABLE],
    ['Address', patient.address ?? NOT_AVAILABLE],
    ['Registered at clinic', patient.assigned_clinic ?? NOT_AVAILABLE],
    ['Registration date', formatDateTime(patient.created_at)],
  ];

  return (
    <div className="space-y-6">
      <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-800">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={patient.name} subtitle={`Patient ${patient.patient_code}`} />
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-2">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className={`text-sm font-medium ${v === NOT_AVAILABLE ? 'text-slate-400' : 'text-navy-950'}`}>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-slate-100 px-5 py-4">
            <p className="text-xs text-slate-500">Medical notes</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-navy-950">{patient.medical_notes || NOT_AVAILABLE}</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Transfer / arrival" subtitle="Most recent transfer for this patient" />
          {activeTransfer ? (
            <div className="space-y-3 px-5 py-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <TransferStatusBadge status={activeTransfer.transfer_status} />
                <ArrivalBadge status={activeTransfer.arrival_status} />
              </div>
              {(
                [
                  ['Transfer ID', activeTransfer.transfer_id ?? '—'],
                  ['Sending clinic', activeTransfer.sending_clinic ?? '—'],
                  ['Receiving hospital', activeTransfer.receiving_hospital ?? '—'],
                  ['Ambulance', activeTransfer.ambulance_id ?? 'Not assigned'],
                  ['ETA', activeTransfer.eta_minutes != null ? `${activeTransfer.eta_minutes} min` : NOT_AVAILABLE],
                ] as Array<[string, string]>
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <span className="text-xs text-slate-500">{k}</span>
                  <span className="text-right font-medium text-navy-950">{v}</span>
                </div>
              ))}
              {user?.role === 'hospital' && activeTransfer && (
                <Link to={`/hospital/incoming/${activeTransfer.id}`} className="block pt-1 text-xs font-medium text-teal-700 hover:text-teal-800">
                  Open transfer details →
                </Link>
              )}
            </div>
          ) : (
            <EmptyState title="No transfer" description="This patient has not been transferred." />
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Latest readings"
          subtitle={latest ? `${formatDateTime(latest.created_at)} · ${SOURCE_LABELS[latest.source] ?? latest.source}` : 'No measurements saved yet'}
          action={latest?.source === 'demonstration' ? <Badge tone="amber">DEMO DATA</Badge> : undefined}
        />
        <div className="px-5 py-4">
          <VitalsStrip
            heartRate={latest?.heart_rate ?? null}
            spo2={latest?.spo2 ?? null}
            temperature={latest?.temperature ?? null}
            ecgAvailable={ecgData.length > 0}
          />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="ECG waveform"
          subtitle={ecgBatch?.captured_at ? `Captured ${formatDateTime(ecgBatch.captured_at)}` : 'Most recent stored ECG batch'}
          action={ecgBatch?.simulated ? <Badge tone="amber">DEMO DATA</Badge> : undefined}
        />
        <div className="px-4 py-4">
          {ecgData.length === 0 ? (
            <EmptyState title={`ECG ${NOT_AVAILABLE}`} description="No ECG samples were stored for this patient." />
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={ecgData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <XAxis dataKey="i" tick={false} stroke="#94a3b8" />
                <YAxis tick={false} width={24} stroke="#94a3b8" domain={['auto', 'auto']} />
                <Line type="linear" dataKey="value" stroke="#0d9488" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Measurement history" subtitle={`${sortedHistory.length} saved measurements`} />
        {sortedHistory.length === 0 ? (
          <EmptyState title="No measurements yet" description="Saved monitoring sessions appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Recorded</th>
                  <th className="px-3 py-2.5 font-medium">Heart rate</th>
                  <th className="px-3 py-2.5 font-medium">Est. SpO₂</th>
                  <th className="px-3 py-2.5 font-medium">Temperature</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-5 py-2.5 text-xs text-slate-600">{formatDateTime(h.created_at)}</td>
                    <td className="px-3 py-2.5 tabular-nums">{reading(h.heart_rate, 'bpm')}</td>
                    <td className="px-3 py-2.5 tabular-nums">{reading(h.spo2, '%')}</td>
                    <td className="px-3 py-2.5 tabular-nums">{reading(h.temperature, '°C')}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={h.source === 'demonstration' ? 'amber' : h.source === 'device' ? 'green' : 'slate'}>
                        {SOURCE_LABELS[h.source] ?? h.source}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
