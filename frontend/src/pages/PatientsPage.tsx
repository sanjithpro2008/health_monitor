import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, UserPlus } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { TransferStatusBadge } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE, formatDateTime } from '@/lib/format';
import { listAmbulanceTransfers, listDevices, listPatients, listRecentReadings } from '@/services/api';
import type { AmbulanceTransfer, DeviceInfo, Patient, VitalReading } from '@/types';

export default function PatientsPage() {
  const [params, setParams] = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [readings, setReadings] = useState<VitalReading[]>([]);
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const query = params.get('q') ?? '';

  const load = useCallback(async () => {
    try {
      setError(null);
      const [p, r, t, d] = await Promise.all([
        listPatients(),
        listRecentReadings(500),
        listAmbulanceTransfers(),
        listDevices().catch(() => [] as DeviceInfo[]),
      ]);
      setPatients(p);
      setReadings(r);
      setTransfers(t);
      setDevices(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['transfer_status_update', 'ambulance_patient', 'device_status'], load, 30000);

  const latestReading = useMemo(() => {
    const map = new Map<string, VitalReading>();
    [...readings]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .forEach((r) => {
        if (r.patient_id && !map.has(r.patient_id)) map.set(r.patient_id, r);
      });
    return map;
  }, [readings]);

  const latestTransfer = useMemo(() => {
    const map = new Map<string, AmbulanceTransfer>();
    [...transfers]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .forEach((t) => {
        if (t.patient_id && !map.has(t.patient_id)) map.set(t.patient_id, t);
      });
    return map;
  }, [transfers]);

  const monitoredIds = useMemo(
    () => new Set(devices.filter((d) => d.is_connected && d.active_patient_id).map((d) => d.active_patient_id as string)),
    [devices],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.patient_code.toLowerCase().includes(q) ||
        (p.contact_number ?? '').includes(q),
    );
  }, [patients, query]);

  if (loading) return <Spinner label="Loading patient records" />;

  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} onRetry={load} />}
      <Card>
        <CardHeader
          title="Patient records"
          subtitle={`${filtered.length} of ${patients.length} patients`}
          action={
            <Link
              to="/clinic/register"
              className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
            >
              <UserPlus className="h-3.5 w-3.5" /> Register patient
            </Link>
          }
        />
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
              placeholder="Search by name, patient ID or phone…"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-navy-950 focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            title={patients.length === 0 ? 'No patients registered yet' : 'No patients match this search'}
            description={patients.length === 0 ? 'Use Patient Registration to add the first patient.' : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Patient ID</th>
                  <th className="px-3 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Age</th>
                  <th className="px-3 py-2.5 font-medium">Registered</th>
                  <th className="px-3 py-2.5 font-medium">Latest readings</th>
                  <th className="px-3 py-2.5 font-medium">Monitoring</th>
                  <th className="px-3 py-2.5 font-medium">Transfer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => {
                  const r = latestReading.get(p.id);
                  const t = latestTransfer.get(p.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium tabular-nums text-teal-700">
                        <Link to={`/clinic/patients/${p.id}`} className="hover:underline">
                          {p.patient_code}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <Link to={`/clinic/patients/${p.id}`} className="font-medium text-navy-950 hover:underline">
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-3 tabular-nums">{p.age ?? '—'}</td>
                      <td className="px-3 py-3 text-xs text-slate-600">{formatDateTime(p.created_at)}</td>
                      <td className="px-3 py-3 text-xs tabular-nums text-slate-700">
                        {r ? (
                          <>
                            HR {r.heart_rate ?? NOT_AVAILABLE} · SpO₂ {r.spo2 ?? NOT_AVAILABLE} · {r.temperature ?? NOT_AVAILABLE}
                            {r.source === 'demonstration' && <Badge tone="amber" className="ml-2">DEMO DATA</Badge>}
                          </>
                        ) : (
                          <span className="text-slate-400">{NOT_AVAILABLE}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {monitoredIds.has(p.id) ? <Badge tone="green">Monitoring</Badge> : <Badge tone="slate">Not monitoring</Badge>}
                      </td>
                      <td className="px-3 py-3">
                        {t ? <TransferStatusBadge status={t.transfer_status} /> : <Badge tone="slate">Not transferred</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
