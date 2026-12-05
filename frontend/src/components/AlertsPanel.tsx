import { useCallback, useEffect, useState } from 'react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { useRealtimeReload } from '@/hooks/useRealtime';
import { formatDateTime } from '@/lib/format';
import { acknowledgeAlert, listAlerts, resolveAlert } from '@/services/careApi';
import type { Alert } from '@/types';

/** Live alerts and history, for clinic staff and doctors. */
export default function AlertsPanel({ patientId }: { patientId?: string }) {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listAlerts(patientId)
      .then((rows) => {
        setAlerts(rows);
        setError(null);
      })
      .catch((err: Error) => setError(err.message));
  }, [patientId]);
  useEffect(load, [load]);
  useRealtimeReload(['alert_created', 'alert_updated'], load, 30000);

  const act = (action: (id: string) => Promise<Alert>, id: string) =>
    action(id)
      .then(load)
      .catch((err: Error) => setError(err.message));

  return (
    <Card>
      <CardHeader title="Emergency alerts" subtitle="Prototype thresholds, not a diagnosis" />
      {error && <ErrorState message={error} onRetry={load} />}
      {!alerts ? (
        !error && <Spinner label="Loading alerts" />
      ) : alerts.length === 0 ? (
        <EmptyState title="No alerts" />
      ) : (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-auto">
          {alerts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
              <div>
                <p className="text-sm font-medium text-navy-950">
                  {a.patient ? `${a.patient.name} (${a.patient.patient_code})` : 'Patient'}
                </p>
                <p className="text-xs text-slate-600">
                  {a.message} · {formatDateTime(a.recorded_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={a.severity === 'critical' ? 'red' : 'amber'}>{a.severity}</Badge>
                <Badge tone="slate">{a.status}</Badge>
                {a.status === 'open' && (
                  <button className="text-xs font-medium text-teal-700 underline" onClick={() => act(acknowledgeAlert, a.id)}>
                    Acknowledge
                  </button>
                )}
                {a.status !== 'resolved' && (
                  <button className="text-xs font-medium text-navy-900 underline" onClick={() => act(resolveAlert, a.id)}>
                    Resolve
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
