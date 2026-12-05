import type { ArrivalStatus, QueueStatus } from '@/types';

/** Shown instead of 0 / blank whenever a reading was never received. */
export const NOT_AVAILABLE = 'Not Available';

/** "72 bpm" or "Not Available". Never renders a missing reading as zero. */
export function reading(value: number | null | undefined, unit = ''): string {
  if (value == null) return NOT_AVAILABLE;
  return unit ? `${value} ${unit}` : String(value);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

/** Waiting duration, e.g. "12 min" or "1h 05m". */
export function duration(fromIso: string, toIso?: string | null): string {
  const end = toIso ? new Date(toIso).getTime() : Date.now();
  const mins = Math.max(0, Math.floor((end - new Date(fromIso).getTime()) / 60000));
  if (mins < 1) return '< 1 min';
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

export const ARRIVAL_LABELS: Record<ArrivalStatus, string> = {
  incoming: 'Incoming',
  acknowledged: 'Acknowledged',
  arrived: 'Arrived',
};

export const QUEUE_LABELS: Record<QueueStatus, string> = {
  waiting: 'Waiting',
  attending: 'Serving',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const SOURCE_LABELS: Record<string, string> = {
  device: 'ESP32 device',
  manual: 'Manual entry',
  demonstration: 'DEMO DATA',
};
