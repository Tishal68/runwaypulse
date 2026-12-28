import { useState } from 'react';
import { Bird, CheckCircle2, MapPin, ShieldAlert } from 'lucide-react';
import type { AlertCategory, AlertSeverity, AlertStatus, HazardAlert } from '../types/aviation';

interface FodWildlifeViewProps {
  alerts: HazardAlert[];
  onDispatchAlert: (id: string) => void;
}

const SEVERITY_BADGE: Record<AlertSeverity, string> = {
  Low: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Medium:
    'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#78350F]/35 dark:text-[#FCD34D] dark:border-[#92400E]',
  Critical:
    'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] dark:bg-[#7F1D1D]/35 dark:text-[#FCA5A5] dark:border-[#991B1B]',
};

const STATUS_META: Record<AlertStatus, { label: string; className: string }> = {
  Open: {
    label: 'Open',
    className: 'text-[#DC2626] dark:text-[#F87171]',
  },
  Dispatched: {
    label: 'Dispatched',
    className: 'text-[#D97706] dark:text-[#FBBF24]',
  },
  Cleared: {
    label: 'Cleared',
    className: 'text-[#059669] dark:text-[#34D399]',
  },
};

export function FodWildlifeView({ alerts, onDispatchAlert }: FodWildlifeViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | AlertCategory>('All');

  const filtered = alerts.filter(
    (a) => categoryFilter === 'All' || a.category === categoryFilter
  );

  const openCount = alerts.filter((a) => a.status === 'Open').length;
  const dispatchedCount = alerts.filter((a) => a.status === 'Dispatched').length;
  const clearedCount = alerts.filter((a) => a.status === 'Cleared').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            FOD &amp; Wildlife
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Automated surface debris scans and approach-path bird-flock proximity alerts.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-1 dark:border-[#1E293B] dark:bg-[#0F172A] self-start"
          role="group"
          aria-label="Filter alert category"
        >
          {(['All', 'FOD', 'Wildlife'] as const).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(cat)}
                className={`rounded px-3 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] text-white dark:bg-[#2563EB]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Concise summary strip */}
      <div className="flex flex-wrap items-center gap-6 border-y border-[#E2E8F0] py-3 text-[13px] dark:border-[#1E293B]">
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Open</span>
          <span className="font-mono font-semibold tabular-nums text-[#DC2626] dark:text-[#F87171]">
            {openCount}
          </span>
        </div>
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Dispatched</span>
          <span className="font-mono font-semibold tabular-nums text-[#D97706] dark:text-[#FBBF24]">
            {dispatchedCount}
          </span>
        </div>
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Cleared</span>
          <span className="font-mono font-semibold tabular-nums text-[#059669] dark:text-[#34D399]">
            {clearedCount}
          </span>
        </div>
      </div>

      {/* Alert cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filtered.map((alert) => {
          const statusMeta = STATUS_META[alert.status];
          const buttonLabel =
            alert.status === 'Open'
              ? 'Dispatch Crew'
              : alert.status === 'Dispatched'
              ? 'Mark Cleared'
              : 'Reopen Alert';

          return (
            <article
              key={alert.id}
              className="flex flex-col overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A]"
            >
              {/* Inspection visual slot */}
              {alert.imageUrl ? (
                <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-[#E2E8F0] bg-slate-900 dark:border-[#1E293B]">
                  <img
                    src={alert.imageUrl}
                    alt={`${alert.category} inspection capture at ${alert.sector}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute bottom-2 left-2 rounded bg-slate-950/75 px-2 py-0.5 font-mono text-[11px] text-slate-100 tabular-nums">
                    {alert.sector} · {Math.round(alert.confidence * 100)}% conf
                  </div>
                </div>
              ) : (
                <div className="flex h-36 items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 dark:border-[#1E293B] dark:bg-[#0B1120]">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]">
                      {alert.category === 'Wildlife' ? (
                        <Bird className="h-5 w-5" />
                      ) : (
                        <ShieldAlert className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="font-mono text-[12px] font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                        {alert.sector}
                      </div>
                      <div className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                        {alert.coordinates}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {Math.round(alert.confidence * 100)}% conf
                  </span>
                </div>
              )}

              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        SEVERITY_BADGE[alert.severity]
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <span className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      {alert.category}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {alert.timestampUtc} UTC
                  </span>
                </div>

                <h2 className="mt-2.5 text-[15px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {alert.title}
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  {alert.description}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {alert.sector}
                  </span>
                  {alert.sizeCm && <span>Est. {alert.sizeCm}</span>}
                  {alert.countLabel && <span>{alert.countLabel}</span>}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#F1F5F9] pt-3.5 dark:border-[#1E293B]">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className={`font-semibold ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                    {alert.dispatchedUnit && alert.status !== 'Open' && (
                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        · {alert.dispatchedUnit}
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      · {alert.updatedAtUtc} UTC
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDispatchAlert(alert.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      alert.status === 'Open'
                        ? 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                        : alert.status === 'Dispatched'
                        ? 'bg-[#059669] text-white hover:bg-[#047857]'
                        : 'border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-slate-700'
                    }`}
                  >
                    {alert.status === 'Dispatched' && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {buttonLabel}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
