import { useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import { RUNWAY_DAY_IMAGE, RUNWAY_NIGHT_IMAGE } from '../data/seedData';
import type { FlightFilter, FlightRecord } from '../types/aviation';
import { flightsToCsv } from '../utils/cvTracker';
import { filterFlights } from '../utils/simulation';

interface FlightArchiveViewProps {
  flights: FlightRecord[];
}

const FILTERS: FlightFilter[] = ['All', 'Landing', 'Takeoff', 'Incursion'];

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

export function FlightArchiveView({ flights }: FlightArchiveViewProps) {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FlightFilter>('All');
  const [selected, setSelected] = useState<FlightRecord | null>(null);

  const filtered = useMemo(
    () => filterFlights(flights, query, activeFilter),
    [flights, query, activeFilter]
  );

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
                onClick={() => setActiveFilter(f)}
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
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Track ID, callsign, type..."
            aria-label="Search flight archive"
            className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] py-2 pl-9 pr-3 text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#F8FAFC] dark:placeholder:text-[#64748B]"
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="overflow-x-auto console-scroll">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                <th className="px-4 py-3 whitespace-nowrap">UTC Timestamp</th>
                <th className="px-4 py-3 whitespace-nowrap">Track ID</th>
                <th className="px-4 py-3 whitespace-nowrap">Aircraft Type</th>
                <th className="px-4 py-3 whitespace-nowrap">Operation</th>
                <th className="px-4 py-3 whitespace-nowrap">Touchdown Quality</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">ROT (sec)</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px] dark:divide-[#1E293B]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-[13px] text-[#64748B] dark:text-[#94A3B8]"
                  >
                    No movements match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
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
                    className="hover:bg-[#F8FAFC] focus:bg-[#EFF6FF] focus:outline-none dark:hover:bg-[#1E293B]/60 dark:focus:bg-[#1E293B] transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap">
                      {row.timestampUtc} UTC
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] font-medium tabular-nums text-[#2563EB] dark:text-[#60A5FA] whitespace-nowrap">
                      {row.trackId}
                      <span className="ml-2 text-[#64748B] dark:text-[#94A3B8] font-normal">
                        {row.callsign}
                      </span>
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

      {/* Slide-over detail drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Movement details for ${selected.trackId}`}>
          <button
            type="button"
            aria-label="Close detail drawer"
            onClick={() => setSelected(null)}
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
          />

          <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E2E8F0] bg-[#FFFFFF] shadow-xl dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 dark:border-[#1E293B]">
              <div>
                <div className="font-mono text-[12px] font-medium text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                  {selected.trackId} · {selected.callsign}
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
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.rotSec.toFixed(1)} sec
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Max Ground Speed</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.maxSpeedKt} kt
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Exit / Phase</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                    {selected.exitTaxiway}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Touchdown Quality</div>
                  <div className={`mt-0.5 text-[13px] font-medium ${qualityTextClass(selected.touchdownQuality)}`}>
                    {selected.touchdownQuality}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">TDZ Offset</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {selected.tdzOffsetM > 0 ? `${selected.tdzOffsetM} m` : '—'}
                  </div>
                </div>
              </div>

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
          </div>
        </div>
      )}
    </div>
  );
}
