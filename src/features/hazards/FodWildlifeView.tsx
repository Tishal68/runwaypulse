import { useState } from 'react';
import {
  Bird,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import type { AlertCategory, AlertSeverity, AlertStatus, HazardAlert } from '../../types/aviation';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';

interface FodWildlifeViewProps {
  alerts: HazardAlert[];
  onTransitionAlert: (
    id: string,
    nextStatus: AlertStatus,
    options?: { note?: string; confirmReopen?: boolean }
  ) => { ok: boolean; error?: string };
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
  Acknowledged: {
    label: 'Acknowledged',
    className: 'text-[#2563EB] dark:text-[#60A5FA]',
  },
  Dispatched: {
    label: 'Dispatched',
    className: 'text-[#D97706] dark:text-[#FBBF24]',
  },
  Resolved: {
    label: 'Resolved',
    className: 'text-[#059669] dark:text-[#34D399]',
  },
};

export function FodWildlifeView({ alerts, onTransitionAlert }: FodWildlifeViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | AlertCategory>('All');
  const [expandedAudit, setExpandedAudit] = useState<Record<string, boolean>>({});
  const [resolveDraftId, setResolveDraftId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [reopenConfirmId, setReopenConfirmId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);

  const filtered = alerts.filter(
    (a) => categoryFilter === 'All' || a.category === categoryFilter
  );

  const openCount = alerts.filter((a) => a.status === 'Open').length;
  const ackCount = alerts.filter((a) => a.status === 'Acknowledged').length;
  const dispatchedCount = alerts.filter((a) => a.status === 'Dispatched').length;
  const resolvedCount = alerts.filter((a) => a.status === 'Resolved').length;

  const TRIAGE_STEPS: Array<{ key: AlertStatus; short: string }> = [
    { key: 'Open', short: 'Open' },
    { key: 'Acknowledged', short: 'Ack' },
    { key: 'Dispatched', short: 'Dispatch' },
    { key: 'Resolved', short: 'Resolved' },
  ];

  const submitResolve = (id: string) => {
    const res = onTransitionAlert(id, 'Resolved', { note: resolveNote });
    if (!res.ok) {
      setActionError({ id, message: res.error ?? 'Resolution note required.' });
      return;
    }
    setActionError(null);
    setResolveDraftId(null);
    setResolveNote('');
  };

  const confirmReopen = (id: string) => {
    const res = onTransitionAlert(id, 'Open', {
      confirmReopen: true,
      note: 'Reopened manually by operator',
    });
    if (!res.ok) {
      setActionError({ id, message: res.error ?? 'Unable to reopen alert.' });
      return;
    }
    setActionError(null);
    setReopenConfirmId(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            FOD &amp; Wildlife
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Audited triage workflow: Open → Acknowledged → Dispatched → Resolved.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-1 dark:border-[#1E293B] dark:bg-[#0F172A] self-start"
          role="group"
          aria-label="Filter alert category"
        >
          {(['All', 'FOD', 'Wildlife', 'Incursion'] as const).map((cat) => {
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

      {/* Summary strip */}
      <div className="flex flex-wrap items-center gap-6 border-y border-[#E2E8F0] py-3 text-[13px] dark:border-[#1E293B]">
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Open</span>
          <span className="font-mono font-semibold tabular-nums text-[#DC2626] dark:text-[#F87171]">
            {openCount}
          </span>
        </div>
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Acknowledged</span>
          <span className="font-mono font-semibold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
            {ackCount}
          </span>
        </div>
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Dispatched</span>
          <span className="font-mono font-semibold tabular-nums text-[#D97706] dark:text-[#FBBF24]">
            {dispatchedCount}
          </span>
        </div>
        <div className="inline-flex items-baseline gap-1.5">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Resolved</span>
          <span className="font-mono font-semibold tabular-nums text-[#059669] dark:text-[#34D399]">
            {resolvedCount}
          </span>
        </div>
      </div>

      {/* Alert cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filtered.map((alert) => {
          const statusMeta = STATUS_META[alert.status];
          const trail = alert.auditTrail ?? [];
          const auditOpen = Boolean(expandedAudit[alert.id]);
          const isResolving = resolveDraftId === alert.id;
          const isReopening = reopenConfirmId === alert.id;
          const errMsg = actionError?.id === alert.id ? actionError.message : null;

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
                  <div className="flex flex-wrap items-center gap-2">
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
                    <ProvenanceBadge source={alert.source} />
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
                  {alert.dedupeKey && <span className="text-[#94A3B8]">30s dedupe</span>}
                </div>

                {/* Compact 4-stage workflow stepper */}
                <div className="mt-3.5 grid grid-cols-4 gap-1" aria-label="Triage progress">
                  {TRIAGE_STEPS.map((step, idx) => {
                    const currentIdx = TRIAGE_STEPS.findIndex((s) => s.key === alert.status);
                    const reached = idx <= currentIdx;
                    const isResolved = alert.status === 'Resolved';
                    const barColor = !reached
                      ? 'bg-[#E2E8F0] dark:bg-[#1E293B]'
                      : isResolved
                      ? 'bg-[#059669]'
                      : idx === 2
                      ? 'bg-[#D97706]'
                      : idx === 0
                      ? 'bg-[#DC2626]'
                      : 'bg-[#2563EB]';
                    return (
                      <div key={step.key}>
                        <div className={`h-1 w-full rounded-full transition-colors ${barColor}`} />
                        <div
                          className={`mt-1 font-mono text-[9.5px] ${
                            reached
                              ? 'font-semibold text-[#0F172A] dark:text-[#E2E8F0]'
                              : 'text-[#94A3B8] dark:text-[#64748B]'
                          }`}
                        >
                          {step.short}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Inline resolution note prompt */}
                {isResolving && (
                  <div className="mt-3 rounded-md border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3 dark:border-[#065F46] dark:bg-[#064E3B]/25">
                    <label className="block text-[11px] font-medium text-[#065F46] dark:text-[#6EE7B7]">
                      Resolution note (required)
                    </label>
                    <input
                      type="text"
                      value={resolveNote}
                      onChange={(e) => {
                        setResolveNote(e.target.value);
                        if (errMsg) setActionError(null);
                      }}
                      placeholder="e.g., Swept sector clear, FOD retrieved"
                      className="mt-1.5 w-full rounded border border-[#A7F3D0] bg-[#FFFFFF] px-2.5 py-1.5 text-[12px] text-[#0F172A] focus:border-[#059669] focus:outline-none dark:border-[#065F46] dark:bg-[#0B1120] dark:text-[#F8FAFC]"
                    />
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setResolveDraftId(null);
                          setResolveNote('');
                          setActionError(null);
                        }}
                        className="rounded border border-[#CBD5E1] px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#334155] dark:text-[#CBD5E1] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => submitResolve(alert.id)}
                        className="inline-flex items-center gap-1 rounded bg-[#059669] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#047857] cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Resolved
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline reopen confirmation prompt */}
                {isReopening && (
                  <div className="mt-3 rounded-md border border-[#FECACA] bg-[#FEF2F2]/70 p-3 dark:border-[#991B1B] dark:bg-[#7F1D1D]/25">
                    <p className="text-[12px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                      Reopen this resolved alert and return it to active triage?
                    </p>
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReopenConfirmId(null)}
                        className="rounded border border-[#CBD5E1] px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#334155] dark:text-[#CBD5E1] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmReopen(alert.id)}
                        className="rounded bg-[#DC2626] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#B91C1C] cursor-pointer"
                      >
                        Confirm Reopen
                      </button>
                    </div>
                  </div>
                )}

                {errMsg && (
                  <p className="mt-2 text-[11px] text-[#DC2626] dark:text-[#F87171]">{errMsg}</p>
                )}

                {/* Action footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F1F5F9] pt-3.5 dark:border-[#1E293B]">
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

                  <div className="flex items-center gap-1.5">
                    {alert.status === 'Open' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onTransitionAlert(alert.id, 'Acknowledged')}
                          className="rounded-md bg-[#2563EB] px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap cursor-pointer"
                        >
                          Acknowledge
                        </button>
                        <button
                          type="button"
                          onClick={() => onTransitionAlert(alert.id, 'Dispatched')}
                          className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                        >
                          Dispatch Crew
                        </button>
                      </>
                    )}
                    {alert.status === 'Acknowledged' && (
                      <button
                        type="button"
                        onClick={() => onTransitionAlert(alert.id, 'Dispatched')}
                        className="rounded-md bg-[#D97706] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#B45309] whitespace-nowrap cursor-pointer"
                      >
                        Dispatch Crew
                      </button>
                    )}
                    {alert.status === 'Dispatched' && (
                      <button
                        type="button"
                        onClick={() => {
                          setResolveDraftId(alert.id);
                          setResolveNote('');
                          setReopenConfirmId(null);
                          setActionError(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#059669] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#047857] whitespace-nowrap cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Resolve
                      </button>
                    )}
                    {alert.status === 'Resolved' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReopenConfirmId(alert.id);
                          setResolveDraftId(null);
                          setActionError(null);
                        }}
                        className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-[#475569] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] whitespace-nowrap cursor-pointer"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable audit trail */}
                {trail.length > 0 && (
                  <div className="mt-3 border-t border-[#F1F5F9] pt-2.5 dark:border-[#1E293B]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAudit((prev) => ({ ...prev, [alert.id]: !prev[alert.id] }))
                      }
                      aria-expanded={auditOpen}
                      className="flex w-full items-center justify-between text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <History className="h-3 w-3" />
                        Audit Trail ({trail.length})
                      </span>
                      {auditOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {auditOpen && (
                      <ol className="mt-2 space-y-1.5 border-l border-[#E2E8F0] pl-3 dark:border-[#334155]">
                        {trail.map((entry, idx) => (
                          <li key={`${entry.timestampUtc}-${idx}`} className="text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                                {entry.action}
                              </span>
                              <span className="font-mono text-[#94A3B8] tabular-nums">
                                {entry.timestampUtc} UTC
                              </span>
                            </div>
                            {entry.note && (
                              <p className="text-[#64748B] dark:text-[#94A3B8]">{entry.note}</p>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
