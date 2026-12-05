import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, CheckCircle2, Clock, ListOrdered, PhoneCall, Search, Star, StarOff, UserPlus } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { QUEUE_LABELS, duration, formatTime } from '@/lib/format';
import {
  callNextToken,
  createQueueToken,
  listPatients,
  listQueueStats,
  listQueueToday,
  setQueuePriority,
  updateQueueStatus,
} from '@/services/api';
import { tokenLabel, type Patient, type QueueStats, type QueueStatus, type QueueToken } from '@/types';

const EMPTY_STATS: QueueStats = { waiting: 0, attending: 0, completed_today: 0, cancelled_today: 0, total_today: 0 };
const STATUS_TONE: Record<QueueStatus, 'amber' | 'teal' | 'green' | 'slate'> = {
  waiting: 'amber',
  attending: 'teal',
  completed: 'green',
  cancelled: 'slate',
};

export default function QueuePage() {
  const [params, setParams] = useSearchParams();
  const [tokens, setTokens] = useState<QueueToken[]>([]);
  const [stats, setStats] = useState<QueueStats>(EMPTY_STATS);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [calling, setCalling] = useState(false);
  const [, tick] = useState(0);

  const [patientId, setPatientId] = useState('');
  const [walkIn, setWalkIn] = useState('');
  const [priority, setPriority] = useState(false);
  const [creating, setCreating] = useState(false);
  const query = params.get('q') ?? '';

  const load = useCallback(async () => {
    try {
      setError(null);
      const [t, s] = await Promise.all([listQueueToday(), listQueueStats()]);
      setTokens(t);
      setStats(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load the queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    listPatients()
      .then(setPatients)
      .catch(() => undefined);
    const id = setInterval(() => tick((n) => n + 1), 30000); // keeps waiting durations fresh
    return () => clearInterval(id);
  }, [load]);
  useRealtimeReload(['queue_update'], load, 30000);

  const patientById = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);

  const byOrder = useCallback(
    (a: QueueToken, b: QueueToken) =>
      a.priority !== b.priority
        ? a.priority === 'priority'
          ? -1
          : 1
        : new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    [],
  );

  const waiting = useMemo(() => tokens.filter((t) => t.status === 'waiting').sort(byOrder), [tokens, byOrder]);
  const serving = useMemo(() => tokens.filter((t) => t.status === 'attending'), [tokens]);

  const matches = useCallback(
    (t: QueueToken) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const code = t.patient_id ? patientById.get(t.patient_id)?.patient_code ?? '' : '';
      return (
        t.patient_name.toLowerCase().includes(q) ||
        tokenLabel(t.token_number).toLowerCase().includes(q) ||
        String(t.token_number) === q ||
        code.toLowerCase().includes(q)
      );
    },
    [query, patientById],
  );

  const allToday = useMemo(
    () => [...tokens].sort((a, b) => a.token_number - b.token_number).filter(matches),
    [tokens, matches],
  );

  const run = async (id: string | null, fn: () => Promise<unknown>, message?: string) => {
    setBusyId(id);
    setError(null);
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

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const p = patientById.get(patientId);
    const name = p?.name ?? walkIn.trim();
    if (name.length < 2) return setError('Select a registered patient or enter a walk-in patient name.');
    setCreating(true);
    try {
      const token = await createQueueToken({ patient_id: p?.id ?? null, patient_name: name, priority: priority ? 'priority' : 'normal' });
      setNotice(`Token ${tokenLabel(token.token_number)} generated for ${name}.`);
      setPatientId('');
      setWalkIn('');
      setPriority(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate a token.');
    } finally {
      setCreating(false);
    }
  };

  const callNext = async () => {
    setCalling(true);
    setError(null);
    try {
      const res = await callNextToken();
      setNotice(res.message || (res.called ? `Now serving ${tokenLabel(res.called.token_number)}.` : 'No patients are waiting.'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not call the next patient.');
    } finally {
      setCalling(false);
    }
  };

  const togglePriority = (t: QueueToken) =>
    run(
      t.id,
      () => setQueuePriority(t.id, t.priority === 'priority' ? 'normal' : 'priority'),
      t.priority === 'priority'
        ? `${tokenLabel(t.token_number)} returned to normal order.`
        : `${tokenLabel(t.token_number)} marked priority by staff. Priority is a clinical decision made by authorised staff, not by sensor values.`,
    );

  if (loading) return <Spinner label="Loading queue" />;

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">{notice}</div>}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <StatCard label="Waiting" value={stats.waiting} icon={<ListOrdered className="h-5 w-5" />} tone="amber" />
        <StatCard label="Serving" value={stats.attending} icon={<PhoneCall className="h-5 w-5" />} tone="teal" />
        <StatCard label="Completed today" value={stats.completed_today} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" />
        <StatCard label="Cancelled today" value={stats.cancelled_today} icon={<Ban className="h-5 w-5" />} tone="navy" />
        <StatCard label="Total today" value={stats.total_today} icon={<Clock className="h-5 w-5" />} tone="navy" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Currently serving"
            subtitle="Call Next completes the current patient and calls the next eligible one"
            action={
              <button
                onClick={callNext}
                disabled={calling || (waiting.length === 0 && serving.length === 0)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <PhoneCall className="h-4 w-4" /> {calling ? 'Calling…' : 'Call Next Patient'}
              </button>
            }
          />
          {serving.length === 0 ? (
            <EmptyState title="No patient is being served" description={waiting.length ? 'Press “Call Next Patient” to start.' : 'The waiting list is empty.'} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {serving.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="flex items-center gap-4">
                    <span className="flex h-14 min-w-14 items-center justify-center rounded-xl bg-teal-600 px-2 text-lg font-bold text-white">
                      {tokenLabel(t.token_number)}
                    </span>
                    <div>
                      <p className="text-base font-semibold text-navy-950">{t.patient_name}</p>
                      <p className="text-xs text-slate-500">
                        {t.patient_id ? patientById.get(t.patient_id)?.patient_code ?? '' : 'Walk-in'} · called {formatTime(t.called_at)}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => run(t.id, () => updateQueueStatus(t.id, 'completed'), `${tokenLabel(t.token_number)} marked completed.`)}
                    disabled={busyId === t.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark as Completed
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader title="Generate token" subtitle="Numbered automatically (R001, R002…)" />
          <form onSubmit={generate} className="space-y-3 px-5 py-4" noValidate>
            <div>
              <label htmlFor="q-patient" className="mb-1 block text-xs font-medium text-navy-900">Registered patient</label>
              <select
                id="q-patient"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
              >
                <option value="">Walk-in / not registered</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.patient_code})
                  </option>
                ))}
              </select>
            </div>
            {!patientId && (
              <div>
                <label htmlFor="q-walkin" className="mb-1 block text-xs font-medium text-navy-900">Walk-in patient name</label>
                <input
                  id="q-walkin"
                  value={walkIn}
                  onChange={(e) => setWalkIn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
            )}
            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={priority} onChange={(e) => setPriority(e.target.checked)} className="mt-0.5" />
              Clinical priority (set only on staff triage decision)
            </label>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" /> {creating ? 'Generating…' : 'Generate Token'}
            </button>
          </form>
        </Card>
      </div>

      <Card>
        <CardHeader title="Waiting list" subtitle="Priority first, then registration time" />
        {waiting.filter(matches).length === 0 ? (
          <EmptyState title={query ? 'No waiting patients match this search' : 'The waiting list is empty'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {waiting.filter(matches).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 min-w-12 items-center justify-center rounded-lg bg-navy-900 px-2 text-sm font-semibold text-white">
                    {tokenLabel(t.token_number)}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-navy-950">
                      {t.patient_name}
                      {t.priority === 'priority' && <Badge tone="amber" className="ml-2">Priority</Badge>}
                    </p>
                    <p className="text-xs text-slate-500">Waiting {duration(t.created_at)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => togglePriority(t)}
                    disabled={busyId === t.id}
                    title="Set or clear clinical priority"
                    aria-label="Toggle clinical priority"
                    className="rounded-lg border border-slate-300 p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {t.priority === 'priority' ? <StarOff className="h-4 w-4" /> : <Star className="h-4 w-4" />}
                  </button>
                  <button
                    onClick={() => run(t.id, () => updateQueueStatus(t.id, 'cancelled'), `${tokenLabel(t.token_number)} cancelled.`)}
                    disabled={busyId === t.id}
                    className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Cancel token
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="All tokens today" subtitle={`${allToday.length} shown`} />
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
              placeholder="Search by name, token (R003) or patient ID…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
        {allToday.length === 0 ? (
          <EmptyState title="No tokens" description={query ? 'Nothing matches this search.' : 'Generate a token to start the queue.'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Token</th>
                  <th className="px-3 py-2.5 font-medium">Patient</th>
                  <th className="px-3 py-2.5 font-medium">Patient ID</th>
                  <th className="px-3 py-2.5 font-medium">Registered</th>
                  <th className="px-3 py-2.5 font-medium">Waiting / total</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allToday.map((t) => (
                  <tr key={t.id}>
                    <td className="px-5 py-2.5 font-semibold tabular-nums text-navy-950">{tokenLabel(t.token_number)}</td>
                    <td className="px-3 py-2.5">
                      {t.patient_name}
                      {t.priority === 'priority' && t.status === 'waiting' && <Badge tone="amber" className="ml-2">Priority</Badge>}
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-slate-600">
                      {t.patient_id ? patientById.get(t.patient_id)?.patient_code ?? '—' : 'Walk-in'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">{formatTime(t.created_at)}</td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-slate-600">
                      {t.status === 'waiting' || t.status === 'attending'
                        ? duration(t.created_at)
                        : duration(t.created_at, t.completed_at ?? t.called_at)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={STATUS_TONE[t.status]}>{QUEUE_LABELS[t.status]}</Badge>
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
