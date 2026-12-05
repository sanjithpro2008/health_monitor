import { useCallback, useEffect, useState } from 'react';
import { Cpu, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { listDevices } from '@/services/api';
import { socket } from '@/services/socketClient';
import { usingRestBackend } from '@/config';
import type { DeviceInfo } from '@/types';

function sensorTone(status: string | null): 'green' | 'red' | 'amber' | 'slate' {
  switch (status) {
    case 'ok':
      return 'green';
    case 'error':
      return 'red';
    case 'warning':
      return 'amber';
    default:
      return 'slate';
  }
}

function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setDevices(await listDevices());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load devices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const off = socket.on('device_status', () => load());
    const id = setInterval(load, 20000);
    return () => {
      off();
      clearInterval(id);
    };
  }, [load]);

  if (loading) return <Spinner label="Loading devices" />;

  return (
    <div className="space-y-6">
      {error && <ErrorState message={error} onRetry={load} />}
      {!usingRestBackend && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          Device registry shows ESP32 gateways that have reported through the backend. No gateway is configured
          (VITE_API_BASE_URL / VITE_WS_URL), so devices that check in will appear once the backend is connected.
        </div>
      )}

      {devices.length === 0 ? (
        <Card>
          <EmptyState
            title="No devices registered"
            description="When an ESP32 device first communicates with the backend, it appears here with sensor states, Wi-Fi information and the last received packet."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {devices.map((d) => (
            <Card key={d.id}>
              <CardHeader
                title={d.device_label || d.device_id}
                subtitle={`Device ID: ${d.device_id}`}
                action={
                  <Badge tone={d.is_connected ? 'green' : 'red'}>
                    {d.is_connected ? 'Connected' : 'Disconnected'}
                  </Badge>
                }
              />
              <div className="space-y-4 px-5 py-4">
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-slate-500">Last communication</p>
                    <p className="font-medium text-navy-950">{timeAgo(d.last_seen_at)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Wi-Fi</p>
                    <p className="flex items-center gap-1.5 font-medium text-navy-950">
                      {d.is_connected ? (
                        <>
                          <Wifi className="h-4 w-4 text-emerald-600" /> {d.wifi_ssid ?? 'Connected'}
                        </>
                      ) : (
                        <>
                          <WifiOff className="h-4 w-4 text-rose-500" /> Offline
                        </>
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Waiting for data</p>
                    <p className="font-medium text-navy-950">
                      {d.is_connected && !d.last_packet ? 'Yes' : d.last_packet ? 'No' : '—'}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Sensors</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={sensorTone(d.max30102_status)}>MAX30102: {d.max30102_status ?? 'unknown'}</Badge>
                    <Badge tone={sensorTone(d.ad8232_status)}>AD8232: {d.ad8232_status ?? 'unknown'}</Badge>
                    <Badge tone={sensorTone(d.ds18b20_status)}>DS18B20: {d.ds18b20_status ?? 'unknown'}</Badge>
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Last sensor packet</p>
                  <pre className="max-h-40 overflow-auto rounded-lg bg-navy-950 px-4 py-3 text-xs leading-relaxed text-teal-200">
                    {d.last_packet ? JSON.stringify(d.last_packet, null, 2) : 'No packets received yet.'}
                  </pre>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <button
        onClick={load}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:bg-slate-50"
      >
        <RefreshCw className="h-4 w-4" /> Refresh device list
      </button>
    </div>
  );
}
