import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Ambulance, Cpu, Droplets, HeartPulse, Send, Thermometer, UserRound, Users, Hourglass } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner, StatCard } from '@/components/ui';
import { TransferStatusBadge } from '@/components/transfer';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { NOT_AVAILABLE, SOURCE_LABELS, formatDateTime, timeAgo } from '@/lib/format';
import { listAmbulanceTransfers, listDevices, listPatients, listRecentReadings } from '@/services/api';
import { socket } from '@/services/socketClient';
import type { AmbulanceTransfer, DeviceInfo, Patient, SensorPacket, VitalReading } from '@/types';

export default function DashboardPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [readings, setReadings] = useState<VitalReading[]>([]);
  const [transfers, setTransfers] = useState<AmbulanceTransfer[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [live, setLive] = useState<{ packet: SensorPacket; at: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [p, r, t, d] = await Promise.all([
        listPatients(),
        listRecentReadings(8),
        listAmbulanceTransfers(),
        listDevices().catch(() => [] as DeviceInfo[]),
      ]);
      setPatients(p);
      setReadings(r);
      setTransfers(t);
      setDevices(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load the clinic overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeReload(['device_status', 'ambulance_patient', 'transfer_status_update'], load, 30000);

  // Live packets from the ESP32 (shown only when they really arrive).
  useEffect(() => socket.on('sensor_update', (packet) => setLive({ packet, at: Date.now() })), []);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, []);

  const connected = devices.filter((d) => d.is_connected);
  const monitored = devices.filter((d) => d.is_connected && d.active_patient_id).length;
  const transferredPatients = useMemo(() => new Set(transfers.map((t) => t.patient_id).filter(Boolean)).size, [transfers]);
  const pendingTransfers = transfers.filter((t) => t.transfer_status === 'assigned' || t.arrival_status === 'incoming').length;
  const liveFresh = live && Date.now() - live.at < 15000 ? live.packet : null;
  const latestSaved = readings[0];

  if (loading) return <Spinner label="Loading clinic overview" />;

  const esp32Tone = connected.length > 0 ? 'green' : devices.length > 0 ? 'red' : 'slate';
  const esp32Label = connected.length > 0 ? 'Connected' : devices.length > 0 ? 'Device Disconnected' : 'No device registered';

  const vitals: Array<[string, number | null | undefined, string, React.ReactNode]> = liveFresh
    ? [
        ['Heart rate', liveFresh.heart_rate, 'bpm', <HeartPulse key="h" className="h-4 w-4" />],
        ['Est. SpO₂', liveFresh.spo2, '%', <Droplets key="s" className="h-4 w-4" />],
        ['Temperature', liveFresh.temperature, '°C', <Thermometer key="t" className="h-4 w-4" />],
      ]
    : [
        ['Heart rate', latestSaved?.heart_rate, 'bpm', <HeartPulse key="h" className="h-4 w-4" />],
        ['Est. SpO₂', latestSaved?.spo2, '%', <Droplets key="s" className="h-4 w-4" />],
        ['Temperature', latestSaved?.temperature, '°C', <Thermometer key="t" className="h-4 w-4" />],
      ];

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Registered patients" value={patients.length} icon={<Users className="h-5 w-5" />} tone="navy" />
        <StatCard label="Currently monitored" value={monitored} icon={<Activity className="h-5 w-5" />} tone="green" hint="Connected device with an active patient" />
        <StatCard label="Patients transferred" value={transferredPatients} icon={<Send className="h-5 w-5" />} tone="teal" />
        <StatCard label="Pending transfers" value={pendingTransfers} icon={<Hourglass className="h-5 w-5" />} tone="amber" hint="Not yet accepted or acknowledged" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader
            title="ESP32 status"
            action={<Badge tone={esp32Tone}>{esp32Label}</Badge>}
          />
          {devices.length === 0 ? (
            <EmptyState title="Waiting for the first device" description="The ESP32 appears here after it sends its first packet to the backend." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${d.is_connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      <Cpu className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-navy-950">{d.device_label || d.device_id}</p>
                      <p className="text-xs text-slate-500">Last data {timeAgo(d.last_seen_at)}</p>
                    </div>
                  </div>
                  <Badge tone={d.is_connected ? 'green' : 'red'}>{d.is_connected ? 'Online' : 'Offline'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Latest sensor readings"
            subtitle={
              liveFresh
                ? `Live from ESP32 · ${new Date(live!.at).toLocaleTimeString()}`
                : latestSaved
                  ? `Last saved measurement · ${formatDateTime(latestSaved.created_at)} · ${SOURCE_LABELS[latestSaved.source] ?? latestSaved.source}`
                  : 'Waiting for Sensor Data'
            }
            action={liveFresh ? <Badge tone="green">LIVE</Badge> : latestSaved?.source === 'demonstration' ? <Badge tone="amber">DEMO DATA</Badge> : undefined}
          />
          <div className="grid grid-cols-3 divide-x divide-slate-100">
            {vitals.map(([label, value, unit, icon]) => (
              <div key={label} className="px-4 py-6 text-center">
                <span className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-navy-50 text-navy-600">{icon}</span>
                <p className={`mt-2 text-xl font-semibold tabular-nums ${value == null ? 'text-slate-400' : 'text-navy-950'}`}>
                  {value == null ? <span className="text-sm font-medium">{NOT_AVAILABLE}</span> : value}
                  {value != null && <span className="ml-1 text-xs font-normal text-slate-500">{unit}</span>}
                </p>
                <p className="text-[11px] text-slate-500">{label}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Recent patient activity" subtitle="Saved measurements" />
          {readings.length === 0 ? (
            <EmptyState title="No measurements yet" description="Readings saved on the monitoring page appear here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {readings.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-50 text-teal-700">
                      <UserRound className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-navy-950">{r.patient?.name ?? 'Unknown patient'}</p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(r.created_at)}
                        {r.source === 'demonstration' && <Badge tone="amber" className="ml-2">DEMO DATA</Badge>}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs tabular-nums text-slate-600">
                    {r.heart_rate ?? '—'} bpm · {r.spo2 ?? '—'}% · {r.temperature ?? '—'}°C
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Transfers"
            subtitle="Latest status from ambulance and hospital"
            action={
              <Link to="/clinic/transfer" className="text-xs font-medium text-teal-700 hover:text-teal-800">
                New transfer
              </Link>
            }
          />
          {transfers.length === 0 ? (
            <EmptyState title="No transfers" description="Patients you send to a hospital are tracked here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {[...transfers]
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .slice(0, 6)
                .map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Ambulance className="h-4 w-4 text-slate-400" />
                      <div>
                        <p className="text-sm font-medium text-navy-950">{t.patient_name}</p>
                        <p className="text-xs text-slate-500">
                          → {t.receiving_hospital ?? '—'} · {t.ambulance_id ?? 'no ambulance'}
                        </p>
                      </div>
                    </div>
                    <TransferStatusBadge status={t.transfer_status} />
                  </li>
                ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link to="/clinic/monitoring" className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-800">
          <Activity className="h-4 w-4" /> Start live monitoring
        </Link>
        <Link to="/clinic/register" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-navy-900 hover:bg-slate-50">
          <Users className="h-4 w-4" /> Register a patient
        </Link>
      </div>
    </div>
  );
}
