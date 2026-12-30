import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Search,
  X,
} from 'lucide-react';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';
import type { FlightRecord, RunwayId } from '../../types/aviation';
import { flightsToCsv } from '../../utils/cvTracker';

interface FlightArchiveViewProps {
  flights: FlightRecord[];
  flightsTruncated?: boolean;
}

type FilterKey = 'All' | 'Landing' | 'Takeoff' | 'Incursion' | 'Live Only';
type RunwayFilter = 'All' | RunwayId;

const FILTERS: FilterKey[] = ['All', 'Landing', 'Takeoff', 'Incursion', 'Live Only'];
const PAGE_SIZE = 25;

function isLiveRecord(f: FlightRecord): boolean {
  return f.source === 'local_cv' || f.source === 'backend';
}

export function FlightArchiveView({
  flights,
  flightsTruncated = false,
}: FlightArchiveViewProps) {
  const todayUtcDate = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('All');
  const [runwayFilter, setRunwayFilter] = useState<RunwayFilter>('All');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [copiedFormat, setCopiedFormat] = useState<'json' | 'csv' | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return flights.filter((f) => {
      if (runwayFilter !== 'All' && f.runway !== runwayFilter) return false;
      const live = isLiveRecord(f);
      if (filter === 'Live Only' && !live) return false;
      if (filter !== 'All' && filter !== 'Live Only' && f.operation !== filter) {
        return false;
      }
      if (dateFilter && (!live || dateFilter !== todayUtcDate)) return false;
      if (!q) return true;
      return (
        f.callsign.toLowerCase().includes(q) ||
        f.trackId.toLowerCase().includes(q) ||
        f.aircraftType.toLowerCase().includes(q) ||
        f.exitTaxiway.toLowerCase().includes(q) ||
        f.runway.toLowerCase().includes(q)
      );
    });
  }, [flights, query, filter, runwayFilter, dateFilter, todayUtcDate]);

  useEffect(() => {
    setPage(1);
  }, [query, filter, runwayFilter, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const selectedFlight = useMemo(
    () => (selectedFlightId ? flights.find((f) => f.id === selectedFlightId) ?? null : null),
    [flights, selectedFlightId]
  );

  const exportCsv = () => {
    const csvContent = flightsToCsv(filtered);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `runwaypulse-flight-archive-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyRow = async (flight: FlightRecord, format: 'json' | 'csv') => {
    const payload =
      format === 'json'
        ? JSON.stringify(
            { ...flight, snapshotDataUrl: flight.snapshotDataUrl ? '[attached]' : undefined },
            null,
            2
          )
        : flightsToCsv([flight]).split('\n')[1] ?? '';
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedFormat(format);
      window.setTimeout(() => setCopiedFormat(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const statusPill = (status: FlightRecord['status']) => {
    if (status === 'Alert') {
      return 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]';
    }
    if (status === 'Flagged') {
      return 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]';
    }
    return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]';
  };

  const renderDetailsContent = (flight: FlightRecord) => (
    <div className="space-y-3.5 text-xs">
      <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-2.5 dark:border-[#1E293B]">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
              {flight.trackId}
            </span>
            <ProvenanceBadge source={flight.source ?? 'demo'} />
          </div>
          <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {flight.callsign} · {flight.aircraftType}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedFlightId(null)}
          aria-label="Close recording details"
          className="rounded p-1 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#172033] dark:hover:bg-[#17243A]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {flight.snapshotDataUrl ? (
        <div className="overflow-hidden rounded-md border border-[#E2E8F0] bg-[#17243A] dark:border-[#1E293B]">
          <img
            src={flight.snapshotDataUrl}
            alt={`Captured detection frame for ${flight.trackId}`}
            className="h-44 w-full object-contain"
          />
        </div>
      ) : (
        <div className="flex h-28 flex-col items-center justify-center rounded-md border border-dashed border-[#E2E8F0] bg-[#F4F6F9] text-[11px] text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A]/40 dark:text-[#94A3B8]">
          <Camera className="mb-1 h-4 w-4" />
          <span>No video snapshot frame attached to seed record</span>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-2 dark:border-[#1E293B] dark:bg-[#17243A]/50">
          <dt className="text-[10px] uppercase tracking-wide text-[#64748B]">Timestamp UTC</dt>
          <dd className="mt-0.5 font-mono font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {flight.timestampUtc} UTC
          </dd>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-2 dark:border-[#1E293B] dark:bg-[#17243A]/50">
          <dt className="text-[10px] uppercase tracking-wide text-[#64748B]">Runway / Exit</dt>
          <dd className="mt-0.5 font-mono font-semibold text-[#172033] dark:text-[#F1F5F9]">
            {flight.runway} · {flight.exitTaxiway}
          </dd>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-2 dark:border-[#1E293B] dark:bg-[#17243A]/50">
          <dt className="text-[10px] uppercase tracking-wide text-[#64748B]">Operation</dt>
          <dd className="mt-0.5 font-semibold text-[#172033] dark:text-[#F1F5F9]">
            {flight.operation} ({flight.touchdownQuality})
          </dd>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-2 dark:border-[#1E293B] dark:bg-[#17243A]/50">
          <dt className="text-[10px] uppercase tracking-wide text-[#64748B]">Confidence</dt>
          <dd className="mt-0.5 font-mono font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {Math.round(flight.confidence * 100)}%
          </dd>
        </div>
      </dl>

      <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-[#64748B]">
            Duration / ROT SLA
          </div>
          <div className="font-mono text-sm font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {flight.rotSec > 0 ? `${flight.rotSec}s` : 'N/A'}
          </div>
        </div>
        {flight.rotSec > 0 && (
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
              flight.rotSec <= 50
                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40'
                : 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40'
            }`}
          >
            {flight.rotSec <= 50 ? 'WITHIN 50s SLA' : 'EXCEEDS 50s SLA'}
          </span>
        )}
      </div>

      {flight.timeline.length > 0 && (
        <div className="border-t border-[#E2E8F0] pt-2.5 dark:border-[#1E293B]">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
            Milestone Timeline
          </div>
          <div className="space-y-1">
            {flight.timeline.map((step, i) => (
              <div
                key={`${step.timeUtc}-${i}`}
                className="flex items-baseline justify-between gap-2 text-[11px]"
              >
                <span className="font-medium text-[#172033] dark:text-[#E2E8F0]">
                  {step.label}: <span className="font-normal text-[#64748B]">{step.detail}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[#64748B] tabular-nums">
                  {step.timeUtc}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
        <span
          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${statusPill(
            flight.status
          )}`}
        >
          STATUS: {flight.status.toUpperCase()}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyRow(flight, 'csv')}
            className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            {copiedFormat === 'csv' ? (
              <Check className="h-3 w-3 text-[#16A36A]" />
            ) : (
              <Copy className="h-3 w-3 text-[#64748B]" />
            )}
            CSV
          </button>
          <button
            type="button"
            onClick={() => void handleCopyRow(flight, 'json')}
            className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            {copiedFormat === 'json' ? (
              <Check className="h-3 w-3 text-[#16A36A]" />
            ) : (
              <Copy className="h-3 w-3 text-[#64748B]" />
            )}
            JSON
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-base font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Flight &amp; Detection Archive
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Searchable log of CV detection snapshots, completed tracks, and baseline movements.
            </p>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 self-start rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#172033] transition hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <Download className="h-3.5 w-3.5 text-[#2563EB]" />
            Export Filtered CSV ({filtered.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Track ID, callsign, aircraft type, taxiway..."
              aria-label="Search recording archive"
              className="w-full rounded-md border border-[#E2E8F0] bg-[#F4F6F9] py-1.5 pl-8 pr-3 text-xs text-[#172033] placeholder-[#64748B] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
            />
          </div>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter archive by UTC date"
            className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1.5 font-mono text-xs text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          />

          <select
            aria-label="Filter archive by runway"
            value={runwayFilter}
            onChange={(e) => setRunwayFilter(e.target.value as RunwayFilter)}
            className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1.5 text-xs font-medium text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <option value="All">All Runways</option>
            <option value="RWY 27L">RWY 27L</option>
            <option value="RWY 09R">RWY 09R</option>
          </select>

          <div className="flex flex-wrap items-center gap-1">
            {FILTERS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  filter === key
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]'
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>

        {flightsTruncated && (
          <p className="font-mono text-[11px] text-[#B45309] dark:text-[#FBBF24]">
            Archive buffer capped at 500 records (oldest session entries rotated).
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A]">
          {/* Mobile Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden dark:divide-[#1E293B]">
            {pageRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No recordings match the selected filters.
              </div>
            ) : (
              pageRows.map((f) => (
                <div key={f.id} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[#172033] dark:text-[#F1F5F9]">
                        {f.trackId}
                      </span>
                      <ProvenanceBadge source={f.source ?? 'demo'} />
                    </div>
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {f.timestampUtc} UTC
                    </span>
                  </div>
                  <div className="text-[#172033] dark:text-[#E2E8F0]">
                    {f.operation} · {f.callsign} ({f.aircraftType}) · {f.runway}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${statusPill(
                        f.status
                      )}`}
                    >
                      {f.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedFlightId(f.id)}
                      className="rounded border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1 text-[11px] font-medium text-[#2563EB] dark:border-[#1E293B] dark:bg-[#17243A]"
                    >
                      Review Details
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]">
                  <th className="px-3.5 py-2.5">Track ID</th>
                  <th className="px-3.5 py-2.5">Timestamp UTC</th>
                  <th className="px-3.5 py-2.5">Runway</th>
                  <th className="px-3.5 py-2.5">Duration / ROT</th>
                  <th className="px-3.5 py-2.5">Detection Summary</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#64748B]">
                      No recordings match the selected filters.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((f) => {
                    const isSelected = selectedFlightId === f.id;
                    return (
                      <tr
                        key={f.id}
                        onClick={() => setSelectedFlightId(f.id)}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-[#EFF6FF]/70 dark:bg-[#1E3A8A]/25'
                            : 'hover:bg-[#F4F6F9]/70 dark:hover:bg-[#17243A]/40'
                        }`}
                      >
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#172033] dark:text-[#F1F5F9]">
                              {f.trackId}
                            </span>
                            <ProvenanceBadge source={f.source ?? 'demo'} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                          {f.timestampUtc} UTC
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[#172033] dark:text-[#E2E8F0]">
                          {f.runway}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-mono font-medium text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                          {f.rotSec > 0 ? `${f.rotSec}s` : '—'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-[#172033] dark:text-[#F1F5F9]">
                            {f.operation} · {f.callsign}
                          </div>
                          <div className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {f.aircraftType} · Exit {f.exitTaxiway} ·{' '}
                            {Math.round(f.confidence * 100)}%
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${statusPill(
                              f.status
                            )}`}
                          >
                            {f.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedFlightId(f.id);
                            }}
                            className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] dark:border-[#1E293B] dark:bg-[#17243A]"
                          >
                            Review
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#64748B] dark:border-[#1E293B] dark:text-[#94A3B8]">
            <span className="font-mono tabular-nums">
              Showing {filtered.length === 0 ? 0 : pageStart + 1}–
              {Math.min(pageStart + PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#172033] disabled:opacity-40 dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <span className="px-2 font-mono text-[11px] tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#172033] disabled:opacity-40 dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <aside
          aria-label="Recording inspection panel"
          className="hidden h-fit rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 xl:block dark:border-[#1E293B] dark:bg-[#0F172A]"
        >
          {selectedFlight ? (
            renderDetailsContent(selectedFlight)
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <FileSpreadsheet className="mb-2 h-6 w-6 text-[#64748B]" />
              <p className="text-xs font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Recording Details Panel
              </p>
              <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Select any row in the archive table to inspect its detection summary, frame snapshot, ROT SLA check, and export data.
              </p>
            </div>
          )}
        </aside>
      </div>

      {selectedFlight && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Recording details"
          className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40 xl:hidden"
          onClick={() => setSelectedFlightId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-md overflow-y-auto border-l border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-xl dark:border-[#1E293B] dark:bg-[#0F172A]"
          >
            {renderDetailsContent(selectedFlight)}
          </div>
        </div>
      )}
    </div>
  );
}
