import { Download } from 'lucide-react';
import type { FlightRecord, HazardAlert } from '../types/aviation';
import { flightsToCsv } from '../utils/cvTracker';

interface AnalyticsViewProps {
  flights: FlightRecord[];
  alerts: HazardAlert[];
}

export function AnalyticsView({ flights, alerts }: AnalyticsViewProps) {
  const validRot = flights.filter((f) => f.rotSec > 0 && f.operation !== 'Incursion');
  const avgRot =
    validRot.length > 0
      ? validRot.reduce((sum, f) => sum + f.rotSec, 0) / validRot.length
      : 0;
  const maxRot =
    validRot.length > 0 ? Math.max(...validRot.map((f) => f.rotSec)) : 0;
  const p90Rot = (() => {
    if (validRot.length === 0) return 0;
    const sorted = [...validRot].map((f) => f.rotSec).sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
    return sorted[idx];
  })();
  const compliantCount = validRot.filter((f) => f.rotSec <= 50).length;
  const compliancePct =
    validRot.length > 0 ? Math.round((compliantCount / validRot.length) * 100) : 100;

  const landings = flights.filter((f) => f.operation === 'Landing').length;
  const takeoffs = flights.filter((f) => f.operation === 'Takeoff').length;
  const incursions = flights.filter((f) => f.operation === 'Incursion').length;

  // ROT histogram buckets (sec)
  const buckets = [
    { label: '0–35s', min: 0, max: 35 },
    { label: '35–42s', min: 35, max: 42 },
    { label: '42–50s', min: 42, max: 50 },
    { label: '50–58s', min: 50, max: 58 },
    { label: '58s+', min: 58, max: 999 },
  ].map((b) => ({
    ...b,
    count: validRot.filter((f) => f.rotSec >= b.min && f.rotSec < b.max).length,
    overTarget: b.min >= 50,
  }));
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  // Confidence distribution
  const confBuckets = [
    { label: '<70%', count: flights.filter((f) => f.confidence < 0.7).length },
    {
      label: '70–84%',
      count: flights.filter((f) => f.confidence >= 0.7 && f.confidence < 0.85).length,
    },
    {
      label: '85–94%',
      count: flights.filter((f) => f.confidence >= 0.85 && f.confidence < 0.95).length,
    },
    { label: '95%+', count: flights.filter((f) => f.confidence >= 0.95).length },
  ];
  const maxConf = Math.max(1, ...confBuckets.map((b) => b.count));

  const fodCount = alerts.filter((a) => a.category === 'FOD').length;
  const wildlifeCount = alerts.filter((a) => a.category === 'Wildlife').length;
  const incursionAlerts = alerts.filter((a) => a.category === 'Incursion').length;

  const handleExportCsv = () => {
    const csv = flightsToCsv(flights);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `runwaypulse-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Analytics
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Runway Occupancy Time compliance, movement mix, detection confidence, and safety trends.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-[12px] font-medium text-[#0F172A] hover:bg-slate-50 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap self-start sm:self-auto transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </button>
      </div>

      {/* Top KPI summary row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Average ROT
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {avgRot.toFixed(1)}
            <span className="ml-1 text-[13px] font-normal text-[#64748B]">sec</span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            Max {maxRot.toFixed(1)}s · {validRot.length} movements
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            P90 Occupancy
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
            {p90Rot.toFixed(1)}
            <span className="ml-1 text-[13px] font-normal text-[#64748B]">sec</span>
          </div>
          <div className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            90th percentile runway hold
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            ROT Target (&le;50s)
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              compliancePct >= 80
                ? 'text-[#059669] dark:text-[#34D399]'
                : 'text-[#D97706] dark:text-[#FBBF24]'
            }`}
          >
            {compliancePct}%
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {compliantCount}/{validRot.length} within SLA
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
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
            {incursionAlerts} confirmed alerts
          </div>
        </div>
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* ROT Distribution Histogram */}
        <section className="lg:col-span-7 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Runway Occupancy Time Distribution
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Bars highlighted in amber exceed the 50-second capacity target.
              </p>
            </div>
          </div>

          <div className="mt-6 flex h-48 items-end gap-3 sm:gap-5 border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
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

        {/* Operations Mix & Hazard Breakdown */}
        <section className="lg:col-span-5 flex flex-col gap-5">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Operation Breakdown
            </h2>
            <div className="mt-4 space-y-3.5">
              {[
                { label: 'Landings', count: landings, color: 'bg-[#2563EB]' },
                { label: 'Takeoffs', count: takeoffs, color: 'bg-[#059669]' },
                { label: 'Incursions', count: incursions, color: 'bg-[#DC2626]' },
              ].map((item) => {
                const pct = flights.length > 0 ? (item.count / flights.length) * 100 : 0;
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
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9] dark:bg-[#1E293B]">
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

          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Safety Queue Composition
            </h2>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-md bg-[#F8FAFC] py-3 dark:bg-[#0B1120]">
                <div className="font-mono text-xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {fodCount}
                </div>
                <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">FOD</div>
              </div>
              <div className="rounded-md bg-[#F8FAFC] py-3 dark:bg-[#0B1120]">
                <div className="font-mono text-xl font-semibold tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                  {wildlifeCount}
                </div>
                <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">Wildlife</div>
              </div>
              <div className="rounded-md bg-[#F8FAFC] py-3 dark:bg-[#0B1120]">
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

      {/* Detector Confidence Distribution */}
      <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Archive Detection Confidence Profile
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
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
