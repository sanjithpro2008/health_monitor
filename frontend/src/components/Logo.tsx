import { Activity } from 'lucide-react';

/** RuralCare mark: pulse icon in a navy tile + wordmark. `tone="light"` is for dark backgrounds. */
export default function Logo({ tone = 'dark', subtitle }: { tone?: 'dark' | 'light'; subtitle?: string }) {
  const light = tone === 'light';
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl ${
          light ? 'bg-teal-500/15 ring-1 ring-teal-400/40' : 'bg-navy-900 shadow-card'
        }`}
      >
        <Activity className={`h-5 w-5 ${light ? 'text-teal-300' : 'text-teal-300'}`} aria-hidden="true" />
      </span>
      <span className="leading-tight">
        <span className={`block font-display text-base font-extrabold tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>
          RuralCare
        </span>
        {subtitle && <span className={`block text-[11px] ${light ? 'text-navy-300' : 'text-slate-500'}`}>{subtitle}</span>}
      </span>
    </span>
  );
}
