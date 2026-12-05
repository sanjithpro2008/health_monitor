import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Ambulance, CheckCircle2, Clock, MapPinned, PhoneCall, Users } from 'lucide-react';
import { Card, CardHeader, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { ArrivalBadge, TransferStatusBadge } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { listAmbulanceTransfers, listQueueStats } from '@/services/api';
import { TRANSFER_STATUSES, TRANSFER_STATUS_LABELS, type AmbulanceTransfer, type QueueStats } from '@/types';

const EMPTY_STATS: QueueStats = { waiting: 0, attending: 0, completed_today: 0, cancelled_today: 0, total_today: 0 };

export default function HospitalOverviewPage() {
  const [stats, setStats] = useState<QueueStats>(EMPTY_STATS);
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [s, t] = await Promise.all([listQueueStats(), listAmbulanceTransfers()]);
      setStats(s);
      setTransfers(t);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['queue_update', 'ambulance_patient', 'transfer_status_update'], load, 30000);

  const incoming = useMemo(() => transfers.filter((t) => t.arrival_status !== 'arrived'), [transfers]);
  const pendingArrivals = useMemo(
    () => incoming.filter((t) => t.transfer_status !== 'arrived' && t.transfer_status !== 'completed'),
    [incoming],
  );

  const queueChart = [
    { name: 'Waiting', value: stats.waiting, color: '#f59e0b' },
    { name: 'Serving', value: stats.attending, color: '#0d9488' },
    { name: 'Completed', value: stats.completed_today, color: '#16a34a' },
    { name: 'Cancelled', value: stats.cancelled_today, color: '#94a3b8' },
  ];
  const transferChart = TRANSFER_STATUSES.map((s) => ({
    name: TRANSFER_STATUS_LABELS[s],
    value: transfers.filter((t) => t.transfer_status === s).length,
  }));

  if (loading) return <Spinner label="Loading hospital overview" />;

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <StatCard label="Total patients today" value={stats.total_today} icon={<Users className="h-5 w-5" />} tone="navy" hint="Queue tokens generated today" />
        <StatCard label="Waiting patients" value={stats.waiting} icon={<Clock className="h-5 w-5" />} tone="amber" />
        <StatCard label="Currently serving" value={stats.attending} icon={<PhoneCall className="h-5 w-5" />} tone="teal" />
        <StatCard label="Incoming ambulance patients" value={incoming.length} icon={<Ambulance className="h-5 w-5" />} tone="teal" hint="Not yet arrived" />
        <StatCard label="Completed consultations" value={stats.completed_today} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" />
        <StatCard label="Pending patient arrivals" value={pendingArrivals.length} icon={<MapPinned className="h-5 w-5" />} tone="amber" hint="Ambulance still en route" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Today's queue" subtitle="Tokens by status" />
          <div className="px-4 py-4">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={queueChart} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <Tooltip />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {queueChart.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Ambulance transfers" subtitle="By current transfer status" />
          <div className="px-4 py-4">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={transferChart} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} stroke="#94a3b8" />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <Tooltip />
                <Bar dataKey="value" fill="#12293f" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Incoming patients"
          subtitle="Sent by rural clinics, visible before arrival"
          action={
            <Link to="/hospital/incoming" className="text-xs font-medium text-teal-700 hover:text-teal-800">
              View all
            </Link>
          }
        />
        {incoming.length === 0 ? (
          <EmptyState title="No incoming patients" description="Transfers sent by clinics appear here in real time." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {incoming.slice(0, 6).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <Link to={`/hospital/incoming/${t.id}`} className="text-sm font-medium text-navy-950 hover:underline">
                    {t.patient_name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {t.sending_clinic ?? 'Unknown clinic'} · {t.ambulance_id ?? 'No ambulance'} · ETA{' '}
                    {t.eta_minutes != null ? `${t.eta_minutes} min` : 'Not Available'}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <TransferStatusBadge status={t.transfer_status} />
                  <ArrivalBadge status={t.arrival_status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
