import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { ArrowLeft, CheckCircle2, HeartPulse, MapPin } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ArrivalBadge, StatusStepper, TransferStatusBadge, VitalsStrip } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE, formatDateTime } from '@/lib/format';
import { getTransfer, listPatientEcg, updateArrivalStatus } from '@/services/api';
import type { AmbulanceTransfer, StoredEcgBatch } from '@/types';

export default function TransferDetailPage() {
  const { id = '' } = useParams();
  const [transfer, setTransfer] = useState<AmbulanceTransfer | null>(null);
  const [ecg, setEcg] = useState<StoredEcgBatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const t = await getTransfer(id);
      setTransfer(t);
      if (t.patient_id && t.ecg_available) {
        const batches = await listPatientEcg(t.patient_id, 1).catch(() => [] as StoredEcgBatch[]);
        setEcg(batches[0] ?? null);
      } else {
        setEcg(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transfer');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);
  useRealtimeReload(['transfer_status_update', 'ambulance_patient'], load);

  const ecgData = useMemo(() => (ecg?.samples ?? []).map((value, i) => ({ i, value })), [ecg]);

  const setArrival = async (status: 'acknowledged' | 'arrived') => {
    if (!transfer) return;
    setBusy(true);
    try {
      setTransfer(await updateArrivalStatus(transfer.id, status));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner label="Loading transfer" />;
  if (!transfer) return <ErrorState message={error ?? 'Transfer not found'} onRetry={load} />;

  const rows: Array<[string, string]> = [
    ['Transfer ID', transfer.transfer_id ?? NOT_AVAILABLE],
    ['Sending clinic', transfer.sending_clinic ?? NOT_AVAILABLE],
    ['Receiving hospital', transfer.receiving_hospital ?? NOT_AVAILABLE],
    ['Ambulance ID', transfer.ambulance_id ?? 'Not assigned'],
    ['Estimated arrival', transfer.eta_minutes != null ? `${transfer.eta_minutes} min` : NOT_AVAILABLE],
    ['Sent at', formatDateTime(transfer.created_at)],
    ['Acknowledged at', transfer.acknowledged_at ? formatDateTime(transfer.acknowledged_at) : 'Not yet'],
    ['Last updated', formatDateTime(transfer.updated_at)],
  ];

  return (
    <div className="space-y-6">
      <Link to="/hospital/incoming" className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-800">
        <ArrowLeft className="h-4 w-4" /> Incoming patients
      </Link>
      {error && <ErrorState message={error} onRetry={load} />}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-navy-950">{transfer.patient_name}</h2>
            <p className="text-xs text-slate-500">
              {transfer.patient_code ?? NOT_AVAILABLE} · {transfer.age != null ? `${transfer.age} yrs` : 'Age not available'} ·{' '}
              {transfer.gender ?? 'Gender not available'}
            </p>
          </div>
          <div className="flex gap-1.5">
            <TransferStatusBadge status={transfer.transfer_status} />
            <ArrivalBadge status={transfer.arrival_status} />
          </div>
        </div>
        <div className="space-y-5 px-5 py-5">
          <StatusStepper status={transfer.transfer_status} />
          <div className="flex flex-wrap gap-2">
            {transfer.patient_id && (
              <Link
                to={`/hospital/patients/${transfer.patient_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-50"
              >
                <HeartPulse className="h-3.5 w-3.5" /> Full patient record &amp; history
              </Link>
            )}
            {transfer.arrival_status === 'incoming' && (
              <button
                onClick={() => setArrival('acknowledged')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledge patient
              </button>
            )}
            {transfer.arrival_status !== 'arrived' && (
              <button
                onClick={() => setArrival('arrived')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800 disabled:opacity-50"
              >
                <MapPin className="h-3.5 w-3.5" /> Mark arrived
              </button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Health readings sent from the clinic" subtitle="Values from the sending clinic's latest measurement" />
          <div className="space-y-4 px-5 py-4">
            <VitalsStrip
              heartRate={transfer.heart_rate}
              spo2={transfer.spo2}
              temperature={transfer.temperature}
              ecgAvailable={transfer.ecg_available}
            />
            {transfer.ecg_available ? (
              ecgData.length > 0 ? (
                <div>
                  <div className="mb-1 flex items-center gap-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">ECG waveform</p>
                    {ecg?.simulated && <Badge tone="amber">DEMO DATA</Badge>}
                  </div>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={ecgData} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                      <XAxis dataKey="i" tick={false} stroke="#94a3b8" />
                      <YAxis tick={false} width={24} stroke="#94a3b8" domain={['auto', 'auto']} />
                      <Line type="linear" dataKey="value" stroke="#0d9488" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-500">ECG is flagged as available but no samples could be loaded.</p>
              )
            ) : (
              <EmptyState title={`ECG ${NOT_AVAILABLE}`} description="The sending clinic did not capture an ECG for this transfer." />
            )}
          </div>
        </Card>

        <Card className="h-fit">
          <CardHeader title="Transfer information" />
          <dl className="space-y-3 px-5 py-4">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 text-sm">
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-navy-950">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card>
        <CardHeader title="Medical notes" />
        <div className="space-y-3 px-5 py-4 text-sm">
          <div>
            <p className="text-xs text-slate-500">Notes from clinic</p>
            <p className="whitespace-pre-wrap text-navy-950">{transfer.emergency_notes || NOT_AVAILABLE}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Additional information</p>
            <p className="whitespace-pre-wrap text-navy-950">{transfer.additional_info || NOT_AVAILABLE}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
