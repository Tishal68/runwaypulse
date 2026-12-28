import { useMemo, useState } from 'react';
import { AlertTriangle, Download } from 'lucide-react';
import type { FlightRecord, HazardAlert, RunwayId } from '../../types/aviation';
import { flightsToCsv } from '../../utils/cvTracker';

interface AnalyticsViewProps {
  flights: FlightRecord[];
  alerts: HazardAlert[];
}

type RunwayFilter = 'All' | RunwayId;
type SourceFilter = 'All' | 'live' | 'demo';

/**
 * Linear-interpolated percentile (fixes nearest-rank off-by-one returning max/P100 on small N).
 */
export function computePercentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(1, p));
  const pos = clamped * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function AnalyticsView({ flights, alerts }: AnalyticsViewProps) {
  const [runwayFilter, setRunwayFilter] = useState<RunwayFilter>('All');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('All');

  const scopedFlights = useMemo(() => {
    return flights.filter((f) => {
      if (runwayFilter !== 'All' && f.runway !== runwayFilter) return false;
      const src = f.source ?? 'demo';
      if (sourceFilter === 'live' && src === 'demo') return false;
      if (sourceFilter === 'demo' && src !== 'demo') return false;
      return true;
    });
  }, [flights, runwayFilter, sourceFilter]);

  const scopedAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (runwayFilter !== 'All' && !a.sector.includes(runwayFilter)) return false;
      const src = a.source ?? 'demo';
      if (sourceFilter === 'live' && src === 'demo') return false;
      if (sourceFilter === 'demo' && src !== 'demo') return false;
      return true;
    });
  }, [alerts, runwayFilter, sourceFilter]);

  const includesDemo = scopedFlights.some((f) => (f.source ?? 'demo') === 'demo');

  const validRot = scopedFlights.filter((f) => f.rotSec > 0 && f.operation !== 'Incursion');
  const avgRot =
    validRot.length > 0
      ? validRot.reduce((sum, f) => sum + f.rotSec, 0) / validRot.length
      : null;
  const maxRot =
    validRot.length > 0 ? Math.max(...validRot.map((f) => f.rotSec)) : null;
  const p90Rot = computePercentile(
    validRot.map((f) => f.rotSec),
    0.9
  );
  const compliantCount = validRot.filter((f) => f.rotSec <= 50).length;
  const compliancePct =
    validRot.length > 0 ? Math.round((compliantCount / validRot.length) * 100) : null;

  const landings = scopedFlights.filter((f) => f.operation === 'Landing').length;
  const takeoffs = scopedFlights.filter((f) => f.operation === 'Takeoff').length;
  const incursions = scopedFlights.filter((f) => f.operation === 'Incursion').length;

  const buckets = [
    { label: '0–35s', min: 0, max: 35 },
    { label: '35–42s', min: 35, max: 42 },
    { label: '42–50s', min: 42, max: 50 },
    { label: '50–58s', min: 50, max: 58 },
    { label: '58s+', min: 58, max: 9999 },
  ].map((b) => ({
    ...b,
    count: validRot.filter((f) => f.rotSec >= b.min && f.rotSec < b.max).length,
    overTarget: b.min >= 50,
  }));
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  const confBuckets = [
    { label: '<70%', count: scopedFlights.filter((f) => f.confidence < 0.7).length },
    {
      label: '70–84%',
      count: scopedFlights.filter((f) => f.confidence >= 0.7 && f.confidence < 0.85).length,
    },
    {
      label: '85–94%',
      count: scopedFlights.filter((f) => f.confidence >= 0.85 && f.confidence < 0.95).length,
    },
    { label: '95%+', count: scopedFlights.filter((f) => f.confidence >= 0.95).length },
  ];
  const maxConf = Math.max(1, ...confBuckets.map((b) => b.count));

  const fodCount = scopedAlerts.filter((a) => a.category === 'FOD').length;
  const wildlifeCount = scopedAlerts.filter((a) => a.category === 'Wildlife').length;
  const incursionAlerts = scopedAlerts.filter((a) => a.category === 'Incursion').length;

  const handleExportCsv = () => {
    const csv = flightsToCsv(scopedFlights);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `runwaypulse-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Analytics
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Runway Occupancy Time compliance, movement mix, detection confidence, and safety trends.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
            role="group"
            aria-label="Filter analytics by runway"
          >
            {(['All', 'RWY 27L', 'RWY 09R'] as RunwayFilter[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={runwayFilter === r}
                onClick={() => setRunwayFilter(r)}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  runwayFilter === r
                    ? 'bg-[#0F172A] text-white dark:bg-[#2563EB]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {r === 'All' ? 'All RWY' : r}
              </button>
            ))}
          </div>

          <div
            className="inline-flex rounded-md border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
            role="group"
            aria-label="Filter analytics by data source"
          >
            {(
              [
                { id: 'All', label: 'All Data' },
                { id: 'live', label: 'Live CV' },
                { id: 'demo', label: 'Demo Only' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={sourceFilter === s.id}
                onClick={() => setSourceFilter(s.id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  sourceFilter === s.id
                    ? 'bg-[#0F172A] text-white dark:bg-[#2563EB]'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={scopedFlights.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-slate-50 disabled:opacity-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV ({scopedFlights.length})
          </button>
        </div>
      </div>

      {includesDemo && (
        <div className="flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-[12px] text-[#475569] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#CBD5E1]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706] dark:text-[#FBBF24]" aria-hidden="true" />
          <span>
            Metrics currently include <strong>DEMO</strong> sample records. Switch filter to{' '}
            <button
              type="button"
              onClick={() => setSourceFilter('live')}
              className="underline font-medium hover:text-[#2563EB] cursor-pointer"
            >
              Live CV
            </button>{' '}
            to isolate real detections.
          </span>
        </div>
      )}

      {/* Top KPI summary row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Average ROT
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {avgRot !== null ? avgRot.toFixed(1) : '—'}
            {avgRot !== null && (
              <span className="ml-1 text-[13px] font-normal text-[#64748B]">sec</span>
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {maxRot !== null ? `Max ${maxRot.toFixed(1)}s · ${validRot.length} movements` : '0 movements in scope'}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            P90 Occupancy
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {p90Rot !== null ? p90Rot.toFixed(1) : '—'}
            {p90Rot !== null && (
              <span className="ml-1 text-[13px] font-normal text-[#64748B]">sec</span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            Linear-interpolated 90th percentile
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            ROT Target (&le;50s)
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              compliancePct === null
                ? 'text-[#64748B] dark:text-[#94A3B8]'
                : compliancePct >= 80
                ? 'text-[#059669] dark:text-[#34D399]'
                : 'text-[#D97706] dark:text-[#FBBF24]'
            }`}
          >
            {compliancePct !== null ? `${compliancePct}%` : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {compliantCount}/{validRot.length} within SLA
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Logged Incursions
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              incursions > 0
                ? 'text-[#DC2626] dark:text-[#F87171]'
                : 'text-[#059669] dark:text-[#34D399]'
            }`}
          >
            {incursions}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {incursionAlerts} alert queue entries
          </div>
        </div>
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Runway Occupancy Time Distribution
          </h2>
          <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
            Bars highlighted in amber exceed the 50-second capacity target.
          </p>

          <div className="mt-5 flex h-44 items-end gap-3 sm:gap-5 border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
            {buckets.map((b) => {
              const heightPct = Math.max(b.count > 0 ? 12 : 2, (b.count / maxBucket) * 100);
              return (
                <div key={b.label} className="flex flex-1 flex-col items-center gap-2 h-full justify-end">
                  <span className="font-mono text-[11px] font-medium tabular-nums text-[#0F172A] dark:text-[#E2E8F0]">
                    {b.count}
                  </span>
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full max-w-[64px] rounded-t transition-all ${
                      b.count === 0
                        ? 'bg-[#E2E8F0] dark:bg-[#1E293B]'
                        : b.overTarget
                        ? 'bg-[#D97706]'
                        : 'bg-[#2563EB]'
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-3 sm:gap-5">
            {buckets.map((b) => (
              <div
                key={`lbl-${b.label}`}
                className="flex-1 text-center font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums"
              >
                {b.label}
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 flex flex-col gap-4">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Operation Breakdown
            </h2>
            <div className="mt-3.5 space-y-3">
              {[
                { label: 'Landings', count: landings, color: 'bg-[#2563EB]' },
                { label: 'Takeoffs', count: takeoffs, color: 'bg-[#059669]' },
                { label: 'Incursions', count: incursions, color: 'bg-[#DC2626]' },
              ].map((item) => {
                const pct = scopedFlights.length > 0 ? (item.count / scopedFlights.length) * 100 : 0;
                return (
                  <div key={item.label}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">
                        {item.label}
                      </span>
                      <span className="font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                        {item.count} ({Math.round(pct)}%)
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#1E293B]">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full ${item.color}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Safety Queue Composition
            </h2>
            <div className="mt-3 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-md bg-[#F8FAFC] py-2.5 dark:bg-[#0B1120]">
                <div className="font-mono text-xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {fodCount}
                </div>
                <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">FOD</div>
              </div>
              <div className="rounded-md bg-[#F8FAFC] py-2.5 dark:bg-[#0B1120]">
                <div className="font-mono text-xl font-semibold tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                  {wildlifeCount}
                </div>
                <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">Wildlife</div>
              </div>
              <div className="rounded-md bg-[#F8FAFC] py-2.5 dark:bg-[#0B1120]">
                <div className="font-mono text-xl font-semibold tabular-nums text-[#DC2626] dark:text-[#F87171]">
                  {incursionAlerts}
                </div>
                <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Incursions
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Archive Detection Confidence Profile
        </h2>
        <div className="mt-3.5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {confBuckets.map((b) => (
            <div key={b.label} className="space-y-1.5">
              <div className="flex items-baseline justify-between text-[12px]">
                <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">{b.label}</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {b.count}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#1E293B]">
                <div
                  style={{ width: `${(b.count / maxConf) * 100}%` }}
                  className="h-full rounded-full bg-[#0F172A] dark:bg-[#60A5FA]"
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
