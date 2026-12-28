import type { DataSource } from '../types/aviation';

interface ProvenanceBadgeProps {
  source?: DataSource;
}

const SOURCE_META: Record<DataSource, { label: string; className: string }> = {
  demo: {
    label: 'DEMO',
    className:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300',
  },
  local_cv: {
    label: 'LOCAL CV',
    className:
      'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] dark:border-[#1D4ED8]/60 dark:bg-[#1E3A8A]/35 dark:text-[#93C5FD]',
  },
  backend: {
    label: 'LIVE',
    className:
      'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#065F46] dark:bg-[#064E3B]/35 dark:text-[#6EE7B7]',
  },
};

export function ProvenanceBadge({ source = 'demo' }: ProvenanceBadgeProps) {
  const meta = SOURCE_META[source];
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide whitespace-nowrap ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
