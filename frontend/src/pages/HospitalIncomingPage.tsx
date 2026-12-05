import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Eye, HeartPulse, ListPlus, MapPin } from 'lucide-react';
import { Card, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ArrivalBadge, TransferStatusBadge, VitalsStrip } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE } from '@/lib/format';
import { createQueueToken, listAmbulanceTransfers, updateArrivalStatus } from '@/services/api';
import { tokenLabel, type AmbulanceTransfer } from '@/types';

type Tab = 'active' | 'arrived' | 'all';

export default function HospitalIncomingPage() {
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('active');

  const load = useCallback(async () => {
    try {
      setError(null);
      setTransfers(await listAmbulanceTransfers());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load incoming patients');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['ambulance_patient', 'transfer_status_update'], load, 30000);

  const sorted = useMemo(
    () => [...transfers].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [transfers],
  );
  const visible = sorted.filter((t) =>
    tab === 'all' ? true : tab === 'arrived' ? t.arrival_status === 'arrived' : t.arrival_status !== 'arrived',
  );
  const activeCount = sorted.filter((t) => t.arrival_status !== 'arrived').length;

  const act = async (t: AmbulanceTransfer, fn: () => Promise<unknown>, message: string) => {
    setBusyId(t.id);
    setNotice(null);
    try {
      await fn();
      if (message) setNotice(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const addToQueue = (t: AmbulanceTransfer) =>
    act(
      t,
      async () => {
        const token = await createQueueToken({ patient_id: t.patient_id, patient_name: t.patient_name, priority: 'normal' });
        setNotice(`${t.patient_name} added to the queue as ${tokenLabel(token.token_number)}.`);
      },
      '',
    );

  if (loading) return <Spinner label="Loading incoming patients" />;

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} onRetry={load} />}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">{notice}</div>}

      <div className="flex gap-2">
        {(
          [
            ['active', `Active (${activeCount})`],
            ['arrived', 'Arrived'],
            ['all', 'All'],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              tab === key ? 'bg-navy-900 text-white' : 'border border-slate-300 bg-white text-navy-900 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <Card>
          <EmptyState
            title="No incoming patients"
            description="When a rural clinic sends a patient, they appear here instantly with readings and ETA."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {visible.map((t) => (
            <Card key={t.id}>
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <Link to={`/hospital/incoming/${t.id}`} className="text-sm font-semibold text-navy-950 hover:underline">
                    {t.patient_name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {t.patient_code ?? NOT_AVAILABLE} · {t.age ?? '—'} yrs · {t.gender ?? '—'}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <TransferStatusBadge status={t.transfer_status} />
                  <ArrivalBadge status={t.arrival_status} />
                </div>
              </div>
              <div className="space-y-3 px-5 py-4">
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-slate-500">Sending clinic</p>
                    <p className="font-medium text-navy-950">{t.sending_clinic ?? NOT_AVAILABLE}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Ambulance</p>
                    <p className="font-medium text-navy-950">{t.ambulance_id ?? 'Not assigned'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Estimated arrival</p>
                    <p className="inline-flex items-center gap-1 font-medium text-navy-950">
                      <Clock className="h-3.5 w-3.5 text-amber-600" />
                      {t.eta_minutes != null ? `${t.eta_minutes} min` : NOT_AVAILABLE}
                    </p>
                  </div>
                </div>

                <VitalsStrip heartRate={t.heart_rate} spo2={t.spo2} temperature={t.temperature} ecgAvailable={t.ecg_available} />

                {t.emergency_notes && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                    <strong className="font-semibold">Medical notes: </strong>
                    {t.emergency_notes}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    to={`/hospital/incoming/${t.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5" /> View patient details
                  </Link>
                  {t.patient_id && (
                    <Link
                      to={`/hospital/patients/${t.patient_id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-50"
                    >
                      <HeartPulse className="h-3.5 w-3.5" /> View health readings
                    </Link>
                  )}
                  {t.arrival_status === 'incoming' && (
                    <button
                      onClick={() => act(t, () => updateArrivalStatus(t.id, 'acknowledged'), `${t.patient_name} acknowledged.`)}
                      disabled={busyId === t.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledge patient
                    </button>
                  )}
                  {t.arrival_status !== 'arrived' && (
                    <button
                      onClick={() => act(t, () => updateArrivalStatus(t.id, 'arrived'), `${t.patient_name} marked as arrived.`)}
                      disabled={busyId === t.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800 disabled:opacity-50"
                    >
                      <MapPin className="h-3.5 w-3.5" /> Mark arrived
                    </button>
                  )}
                  {t.arrival_status === 'arrived' && (
                    <button
                      onClick={() => addToQueue(t)}
                      disabled={busyId === t.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                    >
                      <ListPlus className="h-3.5 w-3.5" /> Add to queue
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
