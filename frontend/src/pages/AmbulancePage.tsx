import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ambulance, CheckCircle2, ChevronRight, Clock, ListChecks, Map as MapIcon, PlayCircle, Truck } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { ArrivalBadge, StatusStepper, TransferStatusBadge, VitalsStrip } from '@/components/transfer';
import SimulatedAmbulanceMap from '@/components/SimulatedAmbulanceMap';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE } from '@/lib/format';
import { listAmbulanceTransfers, updateTransferStatus } from '@/services/api';
import { updateTransferAssignment } from '@/services/careApi';
import { TRANSFER_STATUSES, TRANSFER_STATUS_LABELS, type AmbulanceTransfer, type TransferStatus } from '@/types';

function nextStatus(s: TransferStatus): TransferStatus | null {
  const i = TRANSFER_STATUSES.indexOf(s);
  return i >= 0 && i < TRANSFER_STATUSES.length - 1 ? TRANSFER_STATUSES[i + 1] : null;
}

const ACTION_LABEL: Record<TransferStatus, string> = {
  assigned: 'Assigned',
  accepted: 'Accept transfer',
  picked_up: 'Patient picked up',
  on_the_way: 'Start: on the way',
  arrived: 'Arrived at hospital',
  completed: 'Complete transfer',
};

export default function AmbulancePage() {
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mapId, setMapId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setTransfers(await listAmbulanceTransfers());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transfers');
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
  const open = sorted.filter((t) => t.transfer_status !== 'completed');
  const pending = sorted.filter((t) => t.transfer_status === 'assigned');
  const active = sorted.filter((t) => ['accepted', 'picked_up', 'on_the_way', 'arrived'].includes(t.transfer_status));
  const completed = sorted.filter((t) => t.transfer_status === 'completed');
  const available = active.length === 0;

  const advance = async (t: AmbulanceTransfer, status: TransferStatus) => {
    setBusyId(t.id);
    setError(null);
    try {
      await updateTransferStatus(t.id, status);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the status');
    } finally {
      setBusyId(null);
    }
  };

  const saveEta = async (id: string, value: string) => {
    const eta = Number(value);
    if (value.trim() === '' || !Number.isInteger(eta) || eta < 0) return setError('Enter the ETA in whole minutes.');
    setError(null);
    try {
      await updateTransferAssignment(id, { eta_minutes: eta });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the ETA');
    }
  };

  if (loading) return <Spinner label="Loading transfers" />;

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <StatCard label="Assigned transfers" value={open.length} icon={<ListChecks className="h-5 w-5" />} tone="navy" hint="Not yet completed" />
        <StatCard label="Pending requests" value={pending.length} icon={<Clock className="h-5 w-5" />} tone="amber" hint="Awaiting acceptance" />
        <StatCard label="Active transfers" value={active.length} icon={<Truck className="h-5 w-5" />} tone="teal" />
        <StatCard label="Completed" value={completed.length} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" />
        <StatCard label="Availability" value={available ? 'Available' : 'On transfer'} icon={<Ambulance className="h-5 w-5" />} tone={available ? 'green' : 'amber'} />
      </div>

      {open.length === 0 ? (
        <Card>
          <EmptyState title="No assigned transfers" description="When a clinic assigns a transfer to your ambulance it appears here." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {open.map((t) => {
            const next = nextStatus(t.transfer_status);
            return (
              <Card key={t.id}>
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-semibold text-navy-950">{t.patient_name}</h3>
                    <p className="text-xs text-slate-500">
                      {t.patient_code ?? NOT_AVAILABLE} · {t.age != null ? `${t.age} yrs` : 'Age not available'} · Transfer {t.transfer_id ?? '—'}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <TransferStatusBadge status={t.transfer_status} />
                    <ArrivalBadge status={t.arrival_status} />
                  </div>
                </div>
                <div className="space-y-4 px-5 py-4">
                  <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">From (clinic)</p>
                      <p className="font-medium text-navy-950">{t.sending_clinic ?? NOT_AVAILABLE}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">To (hospital)</p>
                      <p className="font-medium text-navy-950">{t.receiving_hospital ?? NOT_AVAILABLE}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Estimated arrival</p>
                      <p className="font-medium text-navy-950">{t.eta_minutes != null ? `${t.eta_minutes} min` : NOT_AVAILABLE}</p>
                    </div>
                  </div>

                  <VitalsStrip heartRate={t.heart_rate} spo2={t.spo2} temperature={t.temperature} ecgAvailable={t.ecg_available} />

                  {t.emergency_notes && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                      <strong className="font-semibold">Medical notes: </strong>
                      {t.emergency_notes}
                    </div>
                  )}

                  <StatusStepper status={t.transfer_status} />

                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveEta(t.id, String(new FormData(e.currentTarget).get('eta') ?? ''));
                    }}
                  >
                    <input name="eta" type="number" min={0} max={1440} placeholder="New ETA (min)" aria-label="New ETA in minutes" className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <button className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50">Update ETA</button>
                  </form>

                  <div className="flex flex-wrap gap-2">
                    {next && (
                      <button
                        onClick={() => advance(t, next)}
                        disabled={busyId === t.id}
                        className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        <PlayCircle className="h-4 w-4" /> {ACTION_LABEL[next]}
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => setMapId(mapId === t.id ? null : t.id)}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50"
                    >
                      <MapIcon className="h-4 w-4" /> {mapId === t.id ? 'Hide map' : 'Show map (simulated)'}
                    </button>
                  </div>
                  {mapId === t.id && (
                    <SimulatedAmbulanceMap
                      status={t.transfer_status}
                      clinicName={t.sending_clinic ?? 'Sending clinic'}
                      hospitalName={t.receiving_hospital ?? 'Receiving hospital'}
                      ambulanceId={t.ambulance_id ?? 'Ambulance'}
                    />
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-navy-900">Completed transfers</h2>
          <p className="mt-0.5 text-xs text-slate-500">Status flow: {TRANSFER_STATUSES.map((s) => TRANSFER_STATUS_LABELS[s]).join(' → ')}</p>
        </div>
        {completed.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">No completed transfers yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {completed.map((t) => (
              <li key={t.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-navy-950">{t.patient_name}</p>
                  <p className="text-xs text-slate-500">
                    {t.sending_clinic ?? '—'} → {t.receiving_hospital ?? '—'}
                  </p>
                </div>
                <Badge tone="green">Completed</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
