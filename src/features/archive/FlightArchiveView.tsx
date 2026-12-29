import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download, Search, X } from 'lucide-react';
import { RUNWAY_DAY_IMAGE, RUNWAY_NIGHT_IMAGE } from '../../data/seedData';
import type { FlightFilter, FlightRecord } from '../../types/aviation';
import { flightsToCsv } from '../../utils/cvTracker';
import { MAX_FLIGHTS_BUFFER } from '../../utils/runwayStore';
import { filterFlights } from '../../utils/simulation';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';

interface FlightArchiveViewProps {
  flights: FlightRecord[];
  flightsTruncated?: boolean;
}

const FILTERS: FlightFilter[] = ['All', 'Landing', 'Takeoff', 'Incursion'];
const PAGE_SIZE = 25;

function statusTextClass(status: FlightRecord['status']): string {
  if (status === 'Alert') return 'text-[#DC2626] dark:text-[#F87171] font-semibold';
  if (status === 'Flagged') return 'text-[#D97706] dark:text-[#FBBF24] font-semibold';
  return 'text-[#059669] dark:text-[#34D399] font-medium';
}

function qualityTextClass(quality: FlightRecord['touchdownQuality']): string {
  if (quality === 'Long') return 'text-[#D97706] dark:text-[#FBBF24]';
  if (quality === 'Firm') return 'text-[#2563EB] dark:text-[#60A5FA]';
  if (quality === 'Smooth') return 'text-[#059669] dark:text-[#34D399]';
  return 'text-[#64748B] dark:text-[#94A3B8]';
}

export function FlightArchiveView({
  flights,
  flightsTruncated = false,
}: FlightArchiveViewProps) {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FlightFilter>('All');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<FlightRecord | null>(null);
  const [copiedMode, setCopiedMode] = useState<'json' | 'csv' | null>(null);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const handleCopyRecord = (mode: 'json' | 'csv') => {
    if (!selected || !navigator.clipboard) return;
    const text =
      mode === 'json'
        ? JSON.stringify(selected, null, 2)
        : flightsToCsv([selected]);
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 1600);
    }).catch(() => {});
  };

  const filtered = useMemo(
    () => filterFlights(flights, query, activeFilter),
    [flights, query, activeFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const snapshotSrc =
    selected?.snapshotDataUrl ??
    (selected?.snapshotVariant === 'night' ? RUNWAY_NIGHT_IMAGE : RUNWAY_DAY_IMAGE);

  const handleExportCsv = () => {
    const csv = flightsToCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `runwaypulse-archive-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Flight Archive
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Recorded runway movements, touchdown quality classifications, and occupancy durations.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap self-start sm:self-auto transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV ({filtered.length})
        </button>
      </div>

      {flightsTruncated && (
        <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-[12px] text-[#92400E] dark:border-[#92400E]/60 dark:bg-[#78350F]/25 dark:text-[#FCD34D]">
          In-memory buffer cap reached: showing the newest {MAX_FLIGHTS_BUFFER} movement records. Connect a backend database for long-term retention.
        </div>
      )}

      {/* Filter bar + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-1 dark:border-[#1E293B] dark:bg-[#0F172A] self-start"
          role="group"
          aria-label="Filter flight operations"
        >
          {FILTERS.map((f) => {
            const active = activeFilter === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setActiveFilter(f);
                  setPage(1);
                }}
                className={`rounded px-3 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] text-white dark:bg-[#2563EB] dark:text-white'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {f}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B] dark:text-[#94A3B8]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search Track ID, callsign, type..."
            aria-label="Search flight archive"
            className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] py-2 pl-9 pr-3 text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#F8FAFC] dark:placeholder:text-[#64748B]"
          />
        </div>
      </div>

      {/* Narrow-screen card fallback (< md) */}
      <div className="space-y-2.5 md:hidden">
        {pageRows.length === 0 ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-8 text-center text-[13px] text-[#64748B] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            No movements match the current filter.
          </div>
        ) : (
          pageRows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setSelected(row)}
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 text-left hover:bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0F172A] dark:hover:bg-[#1E293B]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-[12px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                  <span>{row.trackId}</span>
                  <span className="font-normal text-[#64748B] dark:text-[#94A3B8]">
                    {row.callsign}
                  </span>
                </div>
                <ProvenanceBadge source={row.source} />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[13px]">
                <span className="text-[#0F172A] dark:text-[#E2E8F0]">
                  {row.aircraftType} · {row.operation}
                </span>
                <span className={statusTextClass(row.status)}>{row.status}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                <span>{row.timestampUtc} UTC · {row.runway}</span>
                <span>
                  <span className={qualityTextClass(row.touchdownQuality)}>
                    {row.touchdownQuality}
                  </span>
                  {' · '}ROT {row.rotSec.toFixed(1)}s
                </span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Desktop Data Table (md+) */}
      <div className="hidden md:block overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="overflow-x-auto console-scroll">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                <th className="sticky left-0 z-10 bg-[#F8FAFC] px-4 py-3 whitespace-nowrap dark:bg-[#0B1120]">
                  Track ID
                </th>
                <th className="px-4 py-3 whitespace-nowrap">UTC Timestamp</th>
                <th className="px-4 py-3 whitespace-nowrap">Aircraft Type</th>
                <th className="px-4 py-3 whitespace-nowrap">Operation</th>
                <th className="px-4 py-3 whitespace-nowrap">Touchdown Quality</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">ROT (sec)</th>
                <th className="px-4 py-3 whitespace-nowrap">Source</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px] dark:divide-[#1E293B]">
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]"
                  >
                    No movements match the current filter.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => setSelected(row)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(row);
                      }
                    }}
                    className="group hover:bg-[#F8FAFC] focus:bg-[#EFF6FF] focus:outline-none dark:hover:bg-[#1E293B]/60 dark:focus:bg-[#1E293B] transition-colors cursor-pointer"
                  >
                    <td className="sticky left-0 z-10 bg-[#FFFFFF] group-hover:bg-[#F8FAFC] dark:bg-[#0F172A] dark:group-hover:bg-[#1E293B]/60 px-4 py-3 font-mono text-[12px] font-medium tabular-nums text-[#2563EB] dark:text-[#60A5FA] whitespace-nowrap">
                      {row.trackId}
                      <span className="ml-2 text-[#64748B] dark:text-[#94A3B8] font-normal">
                        {row.callsign}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap">
                      {row.timestampUtc} UTC
                    </td>
                    <td className="px-4 py-3 text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap">
                      {row.aircraftType}
                    </td>
                    <td className="px-4 py-3 text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {row.operation}
                      <span className="ml-1.5 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        · {row.runway}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 font-medium whitespace-nowrap ${qualityTextClass(
                        row.touchdownQuality
                      )}`}
                    >
                      {row.touchdownQuality}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] font-medium tabular-nums text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                      {row.rotSec.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <ProvenanceBadge source={row.source} />
                    </td>
                    <td className={`px-4 py-3 whitespace-nowrap ${statusTextClass(row.status)}`}>
                      {row.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Client-side pagination */}
      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
          <span className="font-mono tabular-nums">
            Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-medium text-[#0F172A] disabled:opacity-40 hover:bg-slate-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F8FAFC] cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 font-mono tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-medium text-[#0F172A] disabled:opacity-40 hover:bg-slate-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F8FAFC] cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Slide-over detail drawer */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Movement details for ${selected.trackId}`}
        >
          <button
            type="button"
            aria-label="Close detail drawer"
            onClick={() => setSelected(null)}
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
          />

          <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E2E8F0] bg-[#FFFFFF] shadow-xl dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1E293B]">
              <div>
                <div className="flex items-center gap-2 font-mono text-[12px] font-medium text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                  <span>{selected.trackId} · {selected.callsign}</span>
                  <ProvenanceBadge source={selected.source} />
                </div>
                <h2 className="mt-0.5 text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {selected.aircraftType} — {selected.operation}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close drawer"
                className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="console-scroll flex-1 overflow-y-auto p-5 space-y-5">
              {/* Snapshot preview with bounding box */}
              <div>
                <div className="mb-2 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                    Capture Snapshot
                  </span>
                  <span className="font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {selected.timestampUtc} UTC · {Math.round(selected.confidence * 100)}% conf
                  </span>
                </div>
                <div className="relative aspect-[16/9] w-full overflow-hidden rounded-md border border-[#E2E8F0] bg-[#0F172A] dark:border-[#334155]">
                  <img
                    src={snapshotSrc}
                    alt={`Runway snapshot for ${selected.trackId}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div
                    style={{
                      left: `${selected.bboxSnapshot.x}%`,
                      top: `${selected.bboxSnapshot.y}%`,
                      width: `${selected.bboxSnapshot.w}%`,
                      height: `${selected.bboxSnapshot.h}%`,
                    }}
                    className={`absolute border-2 ${
                      selected.operation === 'Incursion'
                        ? 'border-[#DC2626]'
                        : 'border-[#2563EB]'
                    }`}
                  >
                    <span
                      className={`absolute -top-5 left-0 rounded-t px-1.5 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums ${
                        selected.operation === 'Incursion' ? 'bg-[#DC2626]' : 'bg-[#2563EB]'
                      }`}
                    >
                      {selected.trackId}
                    </span>
                  </div>
                </div>
              </div>

              {/* Telemetry key-value grid */}
              <div className="grid grid-cols-2 gap-3 border-y border-[#E2E8F0] py-4 dark:border-[#1E293B]">
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Runway</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.runway}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">ROT Duration</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    <span>{selected.rotSec.toFixed(1)} sec</span>
                    {selected.rotSec > 0 && selected.operation !== 'Incursion' && (
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          selected.rotSec <= 50
                            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#065F46] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7]'
                            : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] dark:border-[#92400E] dark:bg-[#78350F]/35 dark:text-[#FCD34D]'
                        }`}
                      >
                        {selected.rotSec <= 50 ? 'SLA PASS' : 'SLA >50s'}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    Max Ground Speed
                  </div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.calibrated === false
                      ? `~${selected.maxSpeedKt} est. (uncal)`
                      : `${selected.maxSpeedKt} kt`}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Exit / Phase</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                    {selected.exitTaxiway}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    Touchdown Quality
                  </div>
                  <div
                    className={`mt-0.5 text-[13px] font-medium ${qualityTextClass(
                      selected.touchdownQuality
                    )}`}
                  >
                    {selected.touchdownQuality}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">TDZ Offset</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.tdzOffsetM > 0
                      ? selected.calibrated === false
                        ? `~${selected.tdzOffsetM} m (est.)`
                        : `${selected.tdzOffsetM} m`
                      : '—'}
                  </div>
                </div>
              </div>

              {selected.calibrated === false && (
                <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] leading-relaxed text-[#92400E] dark:border-[#92400E]/60 dark:bg-[#78350F]/25 dark:text-[#FCD34D]">
                  Speed and distance values are marked <strong>UNCALIBRATED</strong> because they derive from uncalibrated video pixels without camera homography.
                </div>
              )}

              {/* Movement timeline */}
              <div>
                <h3 className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Movement Timeline
                </h3>
                <ol className="mt-3 space-y-4">
                  {selected.timeline.map((step, idx) => (
                    <li key={`${step.timeUtc}-${idx}`} className="relative pl-5">
                      <span
                        className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ${
                          step.severity === 'critical'
                            ? 'bg-[#DC2626]'
                            : step.severity === 'caution'
                            ? 'bg-[#D97706]'
                            : 'bg-[#2563EB]'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                          {step.label}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {step.timeUtc} UTC
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                        {step.detail}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3 dark:border-[#1E293B] dark:bg-[#0B1120]">
              <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Export record
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyRecord('csv')}
                  className="inline-flex items-center gap-1.5 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F8FAFC] cursor-pointer"
                >
                  {copiedMode === 'csv' ? <Check className="h-3 w-3 text-[#059669]" /> : <Copy className="h-3 w-3" />}
                  {copiedMode === 'csv' ? 'Copied CSV' : 'Copy CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyRecord('json')}
                  className="inline-flex items-center gap-1.5 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F8FAFC] cursor-pointer"
                >
                  {copiedMode === 'json' ? <Check className="h-3 w-3 text-[#059669]" /> : <Copy className="h-3 w-3" />}
                  {copiedMode === 'json' ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
