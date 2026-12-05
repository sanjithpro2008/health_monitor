import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ambulance, Building2, Cpu, Hospital, Radio, Search, UserPlus, Users, Wifi } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { ROLE_LABEL, useAuth } from '@/context/AuthContext';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { formatDateTime, timeAgo } from '@/lib/format';
import { adminCreateUser, adminListUsers, adminLogs, adminOverview, adminUpdateUser } from '@/services/api';
import DevicesPage from '@/pages/DevicesPage';
import type { ActivityEntry, AdminOverview, ManagedUser, Role } from '@/types';

type Tab = 'overview' | 'users' | 'devices' | 'logs';
const ROLES: Role[] = ['clinic', 'ambulance', 'hospital', 'admin', 'doctor'];
const field =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 focus:border-teal-500 focus:outline-none';

function LogTable({ logs }: { logs: ActivityEntry[] }) {
  if (logs.length === 0) return <EmptyState title="No activity recorded yet" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-5 py-2.5 font-medium">Time</th>
            <th className="px-3 py-2.5 font-medium">User</th>
            <th className="px-3 py-2.5 font-medium">Action</th>
            <th className="px-3 py-2.5 font-medium">Detail</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="whitespace-nowrap px-5 py-2.5 text-xs text-slate-600">{formatDateTime(l.ts)}</td>
              <td className="px-3 py-2.5">{l.username ?? 'system'}</td>
              <td className="px-3 py-2.5 font-medium text-navy-950">{l.action}</td>
              <td className="px-3 py-2.5 text-xs text-slate-600">{l.detail ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OverviewTab() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [logs, setLogs] = useState<ActivityEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [o, l] = await Promise.all([adminOverview(), adminLogs(8)]);
      setData(o);
      setLogs(l);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['device_status', 'ambulance_patient', 'transfer_status_update'], load, 20000);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Spinner label="Loading overview" />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Registered clinics" value={data.clinics} icon={<Building2 className="h-5 w-5" />} tone="navy" />
        <StatCard label="Hospitals" value={data.hospitals} icon={<Hospital className="h-5 w-5" />} tone="teal" />
        <StatCard label="Ambulance accounts" value={data.ambulance_accounts} icon={<Ambulance className="h-5 w-5" />} tone="green" />
        <StatCard label="Users (active / total)" value={`${data.users_active} / ${data.users_total}`} icon={<Users className="h-5 w-5" />} tone="navy" />
        <StatCard label="Registered ESP32 devices" value={data.devices_registered} icon={<Cpu className="h-5 w-5" />} tone="navy" />
        <StatCard label="Active devices" value={data.devices_active} icon={<Wifi className="h-5 w-5" />} tone="green" hint="Currently connected" />
        <StatCard label="Active transfers" value={`${data.transfers_active} / ${data.transfers_total}`} icon={<Ambulance className="h-5 w-5" />} tone="amber" hint="Active / total" />
        <StatCard label="Realtime clients" value={data.websocket_clients} icon={<Radio className="h-5 w-5" />} tone="teal" hint="Open WebSocket connections" />
      </div>
      <Card>
        <CardHeader title="Recent system activity" subtitle="Latest events recorded by the backend" />
        <LogTable logs={logs} />
      </Card>
    </div>
  );
}

function UsersTab() {
  const { user: me } = useAuth();
  const [params, setParams] = useSearchParams();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState({ username: '', password: '', full_name: '', role: 'clinic' as Role, organization: '' });
  const [creating, setCreating] = useState(false);
  const query = params.get('q') ?? '';

  const load = useCallback(async () => {
    try {
      setError(null);
      setUsers(await adminListUsers());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q) ||
        (u.organization ?? '').toLowerCase().includes(q) ||
        u.role.includes(q),
    );
  }, [users, query]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (form.username.trim().length < 3) return setError('Username must be at least 3 characters.');
    if (form.password.length < 6) return setError('Password must be at least 6 characters.');
    if (form.full_name.trim().length < 2) return setError('Full name is required.');
    setCreating(true);
    try {
      const created = await adminCreateUser({
        username: form.username.trim(),
        password: form.password,
        full_name: form.full_name.trim(),
        role: form.role,
        organization: form.organization.trim() || null,
      });
      setNotice(`Account "${created.username}" created as ${ROLE_LABEL[created.role]}.`);
      setForm({ username: '', password: '', full_name: '', role: 'clinic', organization: '' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account.');
    } finally {
      setCreating(false);
    }
  };

  const patch = async (u: ManagedUser, change: Partial<{ role: Role; is_active: boolean }>, message: string) => {
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      await adminUpdateUser(u.id, change);
      setNotice(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Spinner label="Loading users" />;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title="User accounts" subtitle={`${filtered.length} of ${users.length} accounts`} />
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
              placeholder="Search users…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
        {notice && <div className="mx-5 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>}
        {error && (
          <div className="mx-5 mt-3">
            <ErrorState message={error} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="mt-2 w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2.5 font-medium">User</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Organisation</th>
                <th className="px-3 py-2.5 font-medium">Last login</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((u) => {
                const self = u.id === me?.id;
                return (
                  <tr key={u.id}>
                    <td className="px-5 py-3">
                      <p className="font-medium text-navy-950">{u.full_name}</p>
                      <p className="text-xs text-slate-500">{u.username}</p>
                    </td>
                    <td className="px-3 py-3">
                      <select
                        value={u.role}
                        disabled={busyId === u.id || self}
                        onChange={(e) => patch(u, { role: e.target.value as Role }, `${u.username} is now ${ROLE_LABEL[e.target.value as Role]}.`)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-60"
                        aria-label={`Role for ${u.username}`}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">{u.organization ?? '—'}</td>
                    <td className="px-3 py-3 text-xs text-slate-600">{u.last_login_at ? timeAgo(u.last_login_at) : 'never'}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <Badge tone={u.is_active ? 'green' : 'red'}>{u.is_active ? 'Active' : 'Deactivated'}</Badge>
                        <button
                          disabled={busyId === u.id || self}
                          onClick={() =>
                            patch(u, { is_active: !u.is_active }, `${u.username} ${u.is_active ? 'deactivated' : 'activated'}.`)
                          }
                          title={self ? 'You cannot deactivate your own account' : undefined}
                          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-navy-900 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="h-fit">
        <CardHeader title="Create account" subtitle="Assign a role to a new user" />
        <form onSubmit={create} className="space-y-3 px-5 py-4" noValidate>
          <div>
            <label htmlFor="u-full" className="mb-1 block text-xs font-medium text-navy-900">Full name</label>
            <input id="u-full" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={field} />
          </div>
          <div>
            <label htmlFor="u-name" className="mb-1 block text-xs font-medium text-navy-900">Username</label>
            <input id="u-name" autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={field} />
          </div>
          <div>
            <label htmlFor="u-pass" className="mb-1 block text-xs font-medium text-navy-900">Temporary password</label>
            <input id="u-pass" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={field} />
          </div>
          <div>
            <label htmlFor="u-role" className="mb-1 block text-xs font-medium text-navy-900">Role</label>
            <select id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} className={field}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="u-org" className="mb-1 block text-xs font-medium text-navy-900">Organisation (clinic / hospital / ambulance)</label>
            <input id="u-org" value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} className={field} />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" /> {creating ? 'Creating…' : 'Create account'}
          </button>
        </form>
      </Card>
    </div>
  );
}

function LogsTab() {
  const [logs, setLogs] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setLogs(await adminLogs(200));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load logs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['notification'], load, 15000);

  if (loading) return <Spinner label="Loading system logs" />;
  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} onRetry={load} />}
      <Card>
        <CardHeader title="System logs" subtitle="Most recent 200 events" />
        <LogTable logs={logs} />
      </Card>
    </div>
  );
}

export default function AdminPage({ tab }: { tab: Tab }) {
  if (tab === 'users') return <UsersTab />;
  if (tab === 'devices') return <DevicesPage />;
  if (tab === 'logs') return <LogsTab />;
  return <OverviewTab />;
}
