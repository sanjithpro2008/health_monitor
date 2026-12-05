import { Check } from 'lucide-react';
import { Badge } from '@/components/ui';
import { ARRIVAL_LABELS, NOT_AVAILABLE } from '@/lib/format';
import { TRANSFER_STATUSES, TRANSFER_STATUS_LABELS, type ArrivalStatus, type TransferStatus } from '@/types';

export function TransferStatusBadge({ status }: { status: TransferStatus }) {
  const tone = status === 'completed' || status === 'arrived' ? 'green' : status === 'assigned' ? 'amber' : 'teal';
  return <Badge tone={tone}>{TRANSFER_STATUS_LABELS[status]}</Badge>;
}

export function ArrivalBadge({ status }: { status: ArrivalStatus }) {
  const tone = status === 'arrived' ? 'green' : status === 'acknowledged' ? 'teal' : 'amber';
  return <Badge tone={tone}>{ARRIVAL_LABELS[status]}</Badge>;
}

/** Horizontal six-step progress indicator: Assigned -> ... -> Completed. */
export function StatusStepper({ status }: { status: TransferStatus }) {
  const current = TRANSFER_STATUSES.indexOf(status);
  return (
    <ol className="flex items-start gap-1 overflow-x-auto pb-1">
      {TRANSFER_STATUSES.map((s, i) => {
        const done = i <= current;
        return (
          <li key={s} className="flex min-w-[64px] flex-1 flex-col items-center text-center">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold ${
                done ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-500'
              }`}
            >
              {done && i < current ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={`mt-1 text-[10px] leading-tight ${i === current ? 'font-semibold text-navy-950' : 'text-slate-500'}`}>
              {TRANSFER_STATUS_LABELS[s]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** HR / SpO2 / temperature / ECG strip. Missing values read "Not Available", never 0. */
export function VitalsStrip({
  heartRate,
  spo2,
  temperature,
  ecgAvailable,
}: {
  heartRate: number | null;
  spo2: number | null;
  temperature: number | null;
  ecgAvailable: boolean;
}) {
  const items: Array<[string, number | null, string]> = [
    ['Heart rate', heartRate, 'bpm'],
    ['Est. SpO₂', spo2, '%'],
    ['Temperature', temperature, '°C'],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 px-4 py-3 sm:grid-cols-4">
      {items.map(([label, value, unit]) => (
        <div key={label}>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
          <p className={`text-sm font-semibold tabular-nums ${value == null ? 'text-slate-400' : 'text-navy-950'}`}>
            {value == null ? NOT_AVAILABLE : `${value} ${unit}`}
          </p>
        </div>
      ))}
      <div>
        <p className="text-[11px] uppercase tracking-wide text-slate-500">ECG</p>
        <p className={`text-sm font-semibold ${ecgAvailable ? 'text-emerald-700' : 'text-slate-400'}`}>
          {ecgAvailable ? 'Available' : NOT_AVAILABLE}
        </p>
      </div>
    </div>
  );
}
