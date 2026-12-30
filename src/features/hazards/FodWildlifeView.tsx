import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ImageOff,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';
import type {
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  HazardAlert,
  RunwayId,
} from '../../types/aviation';
import { isAlertUnresolved } from '../../utils/runwayStore';

interface FodWildlifeViewProps {
  alerts: HazardAlert[];
  onTransitionAlert: (
    id: string,
    nextStatus: AlertStatus,
    options?: { note?: string; confirmReopen?: boolean }
  ) => { ok: boolean; error?: string };
}

type CategoryFilter = 'All' | AlertCategory;
type RunwayFilter = 'All' | RunwayId;

const STAGES: AlertStatus[] = ['Open', 'Acknowledged', 'Dispatched', 'Resolved'];

function severityBadgeCls(severity: AlertSeverity): string {
  if (severity === 'Critical') {
    return 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]';
  }
  if (severity === 'Medium') {
    return 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]';
  }
  return 'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]';
}

export function FodWildlifeView({ alerts, onTransitionAlert }: FodWildlifeViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [runwayFilter, setRunwayFilter] = useState<RunwayFilter>('All');
  const [resolveNotes, setResolveNotes] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  const [expandedAudit, setExpandedAudit] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<{ id: string; msg: string } | null>(null);

  const summary = useMemo(() => {
    let open = 0;
    let ack = 0;
    let disp = 0;
    let resolved = 0;
    for (const a of alerts) {
      if (a.status === 'Open') open += 1;
      else if (a.status === 'Acknowledged') ack += 1;
      else if (a.status === 'Dispatched') disp += 1;
      else resolved += 1;
    }
    return { open, ack, disp, resolved, unresolved: open + ack + disp };
  }, [alerts]);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (categoryFilter !== 'All' && a.category !== categoryFilter) return false;
      if (runwayFilter !== 'All' && !a.sector.includes(runwayFilter)) return false;
      return true;
    });
  }, [alerts, categoryFilter, runwayFilter]);

  const handleStepAction = (
    id: string,
    nextStatus: AlertStatus,
    options?: { note?: string; confirmReopen?: boolean }
  ) => {
    const res = onTransitionAlert(id, nextStatus, options);
    if (!res.ok) {
      setActionError({ id, msg: res.error || 'Transition rejected.' });
      return;
    }
    setActionError(null);
    if (nextStatus === 'Resolved') {
      setResolvingId(null);
      setResolveNotes((prev) => ({ ...prev, [id]: '' }));
    }
    if (nextStatus === 'Open') {
      setReopeningId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Triage Counts */}
      <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-base font-semibold text-[#172033] dark:text-[#F1F5F9]">
              FOD, Wildlife &amp; Incursion Detection Queue
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Review detected surface hazards, inspect frame evidence, and complete audited triage steps.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
            <span className="rounded-md border border-[#FCA5A5] bg-[#FEF2F2] px-2.5 py-1 font-semibold text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40">
              Open: {summary.open}
            </span>
            <span className="rounded-md border border-[#FCD34D] bg-[#FFFBEB] px-2.5 py-1 font-semibold text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]">
              Ack: {summary.ack}
            </span>
            <span className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 font-semibold text-[#2563EB] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]">
              Dispatched: {summary.disp}
            </span>
            <span className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 font-semibold text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
              Resolved: {summary.resolved}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', 'FOD', 'Wildlife', 'Incursion'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  categoryFilter === cat
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter hazards by runway"
            value={runwayFilter}
            onChange={(e) => setRunwayFilter(e.target.value as RunwayFilter)}
            className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1 text-xs font-medium text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <option value="All">All Sectors / Runways</option>
            <option value="RWY 27L">RWY 27L</option>
            <option value="RWY 09R">RWY 09R</option>
          </select>
        </div>
      </div>

      {/* Detection Event Cards */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E8F0] bg-[#FFFFFF] p-10 text-center dark:border-[#1E293B] dark:bg-[#0F172A]">
          <CheckCircle2 className="mb-2 h-6 w-6 text-[#16A36A]" />
          <p className="text-sm font-medium text-[#172033] dark:text-[#F1F5F9]">
            No detection events match these filters
          </p>
          <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Auto-captured incursion and hazard detections appear here when verified in Live Monitor.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((alert) => {
            const stageIdx = Math.max(0, STAGES.indexOf(alert.status));
            const unresolved = isAlertUnresolved(alert.status);
            const showAudit = Boolean(expandedAudit[alert.id]);
            const isResolving = resolvingId === alert.id;
            const isReopening = reopeningId === alert.id;

            return (
              <article
                key={alert.id}
                className={`rounded-lg border bg-[#FFFFFF] p-4 dark:bg-[#0F172A] ${
                  unresolved && alert.severity === 'Critical'
                    ? 'border-[#FCA5A5] dark:border-[#7F1D1D]'
                    : 'border-[#E2E8F0] dark:border-[#1E293B]'
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row">
                  {/* Evidence Thumbnail */}
                  <div className="w-full shrink-0 overflow-hidden rounded-md border border-[#E2E8F0] bg-[#17243A] lg:w-52 dark:border-[#1E293B]">
                    {alert.imageUrl ? (
                      <img
                        src={alert.imageUrl}
                        alt={`Detection frame for ${alert.title}`}
                        className="h-36 w-full object-cover lg:h-full lg:min-h-[132px]"
                      />
                    ) : (
                      <div className="flex h-36 flex-col items-center justify-center gap-1 text-[11px] text-[#94A3B8] lg:h-full lg:min-h-[132px]">
                        <ImageOff className="h-4 w-4" />
                        <span>No image preview</span>
                      </div>
                    )}
                  </div>

                  {/* Metadata & Triage */}
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${severityBadgeCls(
                              alert.severity
                            )}`}
                          >
                            {alert.severity === 'Critical' ? (
                              <ShieldAlert className="h-3 w-3" />
                            ) : (
                              <AlertTriangle className="h-3 w-3" />
                            )}
                            {alert.severity.toUpperCase()} · {alert.category.toUpperCase()}
                          </span>
                          <ProvenanceBadge source={alert.source ?? 'demo'} />
                          <span className="font-mono text-xs font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                            Conf: {Math.round(alert.confidence * 100)}%
                          </span>
                        </div>

                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                          <Clock className="h-3 w-3" />
                          {alert.timestampUtc} UTC
                        </span>
                      </div>

                      <h2 className="mt-2 text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                        {alert.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {alert.description}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1 text-[#172033] dark:text-[#E2E8F0]">
                          <MapPin className="h-3 w-3 text-[#2563EB]" />
                          {alert.sector}
                        </span>
                        <span>Coords: {alert.coordinates}</span>
                        {alert.sizeCm && <span>Est. Size: {alert.sizeCm}</span>}
                        {alert.countLabel && <span>Count: {alert.countLabel}</span>}
                        {alert.dispatchedUnit && <span>Unit: {alert.dispatchedUnit}</span>}
                      </div>
                    </div>

                    {/* 4-Stage Status Stepper + Action Buttons */}
                    <div className="space-y-2.5 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1" aria-label="Triage progress">
                          {STAGES.map((stage, idx) => {
                            const reached = idx <= stageIdx;
                            const isCurrent = idx === stageIdx;
                            return (
                              <div key={stage} className="flex items-center gap-1">
                                <span
                                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium ${
                                    isCurrent
                                      ? alert.status === 'Resolved'
                                        ? 'bg-[#16A36A] text-[#FFFFFF]'
                                        : 'bg-[#2563EB] text-[#FFFFFF]'
                                      : reached
                                        ? 'bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                                        : 'bg-[#F4F6F9] text-[#64748B] dark:bg-[#17243A] dark:text-[#64748B]'
                                  }`}
                                >
                                  {stage}
                                </span>
                                {idx < STAGES.length - 1 && (
                                  <span className="text-[10px] text-[#94A3B8]">&rarr;</span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {alert.status === 'Open' && (
                            <button
                              type="button"
                              onClick={() => handleStepAction(alert.id, 'Acknowledged')}
                              className="rounded-md bg-[#2563EB] px-2.5 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-[#1D4ED8]"
                            >
                              Acknowledge
                            </button>
                          )}
                          {(alert.status === 'Open' || alert.status === 'Acknowledged') && (
                            <button
                              type="button"
                              onClick={() => handleStepAction(alert.id, 'Dispatched')}
                              className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
                            >
                              Dispatch Unit
                            </button>
                          )}
                          {alert.status !== 'Resolved' && !isResolving && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingId(alert.id);
                                setActionError(null);
                              }}
                              className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-xs font-medium text-[#16A36A] hover:bg-[#DCFCE7] dark:border-[#14532D] dark:bg-[#052E16]/40"
                            >
                              Resolve
                            </button>
                          )}
                          {alert.status === 'Resolved' && !isReopening && (
                            <button
                              type="button"
                              onClick={() => {
                                setReopeningId(alert.id);
                                setActionError(null);
                              }}
                              className="rounded-md border border-[#FCD34D] bg-[#FFFBEB] px-2.5 py-1 text-xs font-medium text-[#B45309] hover:bg-[#FEF3C7] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]"
                            >
                              Reopen
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAudit((prev) => ({ ...prev, [alert.id]: !showAudit }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2 py-1 text-[11px] font-medium text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A]"
                          >
                            Audit ({alert.auditTrail?.length ?? 0})
                            {showAudit ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Resolution Note Box */}
                      {isResolving && (
                        <div className="flex flex-col gap-2 rounded-md border border-[#E2E8F0] bg-[#F4F6F9] p-2.5 sm:flex-row sm:items-center dark:border-[#1E293B] dark:bg-[#17243A]">
                          <input
                            type="text"
                            value={resolveNotes[alert.id] ?? ''}
                            onChange={(e) =>
                              setResolveNotes((prev) => ({ ...prev, [alert.id]: e.target.value }))
                            }
                            placeholder="Required clearance note (e.g., Sweeper Unit 2 cleared Sector B3)..."
                            aria-label="Resolution note"
                            className="flex-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleStepAction(alert.id, 'Resolved', {
                                  note: resolveNotes[alert.id] ?? '',
                                })
                              }
                              className="rounded bg-[#16A36A] px-2.5 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-[#15803D]"
                            >
                              Confirm Resolve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingId(null);
                                setActionError(null);
                              }}
                              className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#0F172A]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Reopen Confirmation Box */}
                      {isReopening && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FCD34D] bg-[#FFFBEB] p-2.5 text-xs dark:border-[#78350F] dark:bg-[#451A03]/40">
                          <span className="text-[#92400E] dark:text-[#FDE68A]">
                            Confirm reopening resolved detection alert?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleStepAction(alert.id, 'Open', { confirmReopen: true })
                              }
                              className="rounded bg-[#F59E0B] px-2.5 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-[#D97706]"
                            >
                              Confirm Reopen
                            </button>
                            <button
                              type="button"
                              onClick={() => setReopeningId(null)}
                              className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-xs text-[#64748B] dark:bg-[#0F172A]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {actionError && actionError.id === alert.id && (
                        <p className="text-xs font-medium text-[#DC4444]" role="alert">
                          {actionError.msg}
                        </p>
                      )}

                      {/* Expandable Audit Trail */}
                      {showAudit && (
                        <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/70 p-2.5 text-[11px] dark:border-[#1E293B] dark:bg-[#17243A]/50">
                          {!alert.auditTrail || alert.auditTrail.length === 0 ? (
                            <span className="text-[#64748B]">
                              Initial detection logged at {alert.updatedAtUtc} UTC.
                            </span>
                          ) : (
                            <ul className="space-y-1">
                              {alert.auditTrail.map((entry, idx) => (
                                <li
                                  key={`${entry.timestampUtc}-${idx}`}
                                  className="flex flex-wrap items-baseline justify-between gap-2"
                                >
                                  <span className="text-[#172033] dark:text-[#E2E8F0]">
                                    <strong className="font-mono">{entry.action}</strong>
                                    {entry.note ? ` — ${entry.note}` : ''}
                                  </span>
                                  <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                    {entry.timestampUtc} UTC
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
