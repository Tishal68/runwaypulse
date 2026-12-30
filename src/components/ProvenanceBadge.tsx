import type { DataSource } from '../types/aviation';

interface ProvenanceBadgeProps {
  source?: DataSource;
}

const SOURCE_META: Record<DataSource, { label: string; className: string }> = {
  demo: {
    label: 'DEMO',
    className:
      'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]',
  },
  local_cv: {
    label: 'LOCAL CV',
    className:
      'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] dark:border-[#1D4ED8]/60 dark:bg-[#1E3A8A]/35 dark:text-[#93C5FD]',
  },
  backend: {
    label: 'BACKEND CV',
    className:
      'border-[#99F6E4] bg-[#F0FDFA] text-[#0F9D91] dark:border-[#0F766E] dark:bg-[#134E4A]/40 dark:text-[#5EEAD4]',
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
