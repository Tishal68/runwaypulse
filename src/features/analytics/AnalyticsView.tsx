import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  Download,
  Gauge,
  Plane,
  ShieldAlert,
} from 'lucide-react';
import type {
  FlightRecord,
  HazardAlert,
  RunwayId,
  TelemetrySamplePoint,
} from '../../types/aviation';
import { escapeCsvCell } from '../../utils/cvTracker';

interface AnalyticsViewProps {
  flights: FlightRecord[];
  alerts: HazardAlert[];
  telemetryHistory?: TelemetrySamplePoint[];
  liveFps?: number;
  liveLatencyMs?: number;
}

type RunwayFilter = 'All' | RunwayId;
type SourceFilter = 'All' | 'live' | 'demo';

function isLiveFlightSource(source?: FlightRecord['source']): boolean {
  return source === 'local_cv' || source === 'backend';
}

function isLiveAlertSource(alert: HazardAlert): boolean {
  return alert.source === 'local_cv' || alert.source === 'backend' || alert.id.startsWith('alert-auto-');
}

function computePercentile(sortedAsc: number[], pct: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sortedAsc.length) - 1)
  );
  return sortedAsc[idx];
}

export function AnalyticsView({
  flights,
  alerts,
  telemetryHistory = [],
  liveFps = 0,
  liveLatencyMs = 0,
}: AnalyticsViewProps) {
  const todayUtcDate = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [runwayFilter, setRunwayFilter] = useState<RunwayFilter>('All');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('All');
  const [dateFilter, setDateFilter] = useState<string>('');

  const scopedFlights = useMemo(() => {
    return flights.filter((f) => {
      if (runwayFilter !== 'All' && f.runway !== runwayFilter) return false;
      const live = isLiveFlightSource(f.source);
      if (sourceFilter === 'live' && !live) return false;
      if (sourceFilter === 'demo' && live) return false;
      if (dateFilter && (!live || dateFilter !== todayUtcDate)) return false;
      return true;
    });
  }, [flights, runwayFilter, sourceFilter, dateFilter, todayUtcDate]);

  const scopedAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (runwayFilter !== 'All' && !a.sector.includes(runwayFilter)) return false;
      const live = isLiveAlertSource(a);
      if (sourceFilter === 'live' && !live) return false;
      if (sourceFilter === 'demo' && live) return false;
      if (dateFilter && (!live || dateFilter !== todayUtcDate)) return false;
      return true;
    });
  }, [alerts, runwayFilter, sourceFilter, dateFilter, todayUtcDate]);

  const scopedTelemetry = useMemo(() => {
    if (sourceFilter === 'demo') return [];
    if (dateFilter && dateFilter !== todayUtcDate) return [];
    return telemetryHistory.filter(
      (pt) => runwayFilter === 'All' || pt.runway === runwayFilter
    );
  }, [telemetryHistory, runwayFilter, sourceFilter, dateFilter, todayUtcDate]);

  const stats = useMemo(() => {
    const landings = scopedFlights.filter((f) => f.operation === 'Landing').length;
    const takeoffs = scopedFlights.filter((f) => f.operation === 'Takeoff').length;
    const incursions = scopedFlights.filter((f) => f.operation === 'Incursion').length;
    const aircraftCount = landings + takeoffs;
    const vehicleRelatedCount = scopedFlights.filter(
      (f) =>
        f.operation === 'Incursion' ||
        /veh|truck|car|bus|cart|tug|gv/i.test(`${f.trackId} ${f.aircraftType}`)
    ).length;

    const liveCount = scopedFlights.filter((f) => isLiveFlightSource(f.source)).length;
    const demoCount = scopedFlights.length - liveCount;

    const rotValues = scopedFlights
      .filter((f) => f.rotSec > 0 && f.operation !== 'Incursion')
      .map((f) => f.rotSec)
      .sort((a, b) => a - b);

    const avgRot =
      rotValues.length > 0
        ? Math.round(rotValues.reduce((s, v) => s + v, 0) / rotValues.length)
        : 0;
    const p90Rot = computePercentile(rotValues, 90);

    const avgConfPct =
      scopedFlights.length > 0
        ? Math.round(
            (scopedFlights.reduce((sum, f) => sum + f.confidence, 0) /
              scopedFlights.length) *
              100
          )
        : 0;

    const confBuckets = {
      high: scopedFlights.filter((f) => f.confidence >= 0.8).length,
      med: scopedFlights.filter((f) => f.confidence >= 0.5 && f.confidence < 0.8).length,
      low: scopedFlights.filter((f) => f.confidence < 0.5).length,
    };

    const rotBuckets = [
      { label: '< 40s', count: rotValues.filter((v) => v < 40).length, color: '#16A36A' },
      {
        label: '40–50s',
        count: rotValues.filter((v) => v >= 40 && v <= 50).length,
        color: '#2563EB',
      },
      {
        label: '51–60s',
        count: rotValues.filter((v) => v > 50 && v <= 60).length,
        color: '#F59E0B',
      },
      { label: '> 60s', count: rotValues.filter((v) => v > 60).length, color: '#DC4444' },
    ];
    const maxRotBucket = Math.max(1, ...rotBuckets.map((b) => b.count));

    const openAlerts = scopedAlerts.filter((a) => a.status !== 'Resolved').length;

    const avgFps =
      scopedTelemetry.length > 0
        ? scopedTelemetry.reduce((s, p) => s + p.fps, 0) / scopedTelemetry.length
        : liveFps;
    const avgLatency =
      scopedTelemetry.length > 0
        ? Math.round(
            scopedTelemetry.reduce((s, p) => s + p.latencyMs, 0) / scopedTelemetry.length
          )
        : Math.round(liveLatencyMs);

    return {
      totalRecords: scopedFlights.length,
      aircraftCount,
      vehicleRelatedCount,
      landings,
      takeoffs,
      incursions,
      liveCount,
      demoCount,
      avgRot,
      p90Rot,
      rotSamples: rotValues.length,
      avgConfPct,
      confBuckets,
      rotBuckets,
      maxRotBucket,
      totalAlerts: scopedAlerts.length,
      openAlerts,
      avgFps,
      avgLatency,
    };
  }, [scopedFlights, scopedAlerts, scopedTelemetry, liveFps, liveLatencyMs]);

  const chartGeometry = useMemo(() => {
    const pts = scopedTelemetry;
    if (pts.length === 0) return null;

    const width = 620;
    const height = 180;
    const padL = 36;
    const padR = 36;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxFps = Math.max(15, Math.ceil(Math.max(...pts.map((p) => p.fps)) * 1.2));
    const maxLat = Math.max(50, Math.ceil(Math.max(...pts.map((p) => p.latencyMs)) * 1.2));

    const coords = pts.map((p, i) => {
      const x =
        pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW;
      const yFps = padT + plotH - (p.fps / maxFps) * plotH;
      const yLat = padT + plotH - (p.latencyMs / maxLat) * plotH;
      return { x, yFps, yLat, p };
    });

    const fpsPoints = coords.map((c) => `${c.x.toFixed(1)},${c.yFps.toFixed(1)}`).join(' ');
    const latPoints = coords.map((c) => `${c.x.toFixed(1)},${c.yLat.toFixed(1)}`).join(' ');

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotH,
      maxFps,
      maxLat,
      coords,
      fpsPoints,
      latPoints,
    };
  }, [scopedTelemetry]);

  const handleExportSummary = () => {
    const rows = [
      ['Metric', 'Value', 'Scope'],
      ['Runway Filter', runwayFilter, 'Filter'],
      ['Source Filter', sourceFilter, 'Filter'],
      ['Date Filter (UTC)', dateFilter || 'All', 'Filter'],
      ['Total Records', String(stats.totalRecords), 'Flights'],
      ['Aircraft Detections (Landing/Takeoff)', String(stats.aircraftCount), 'Flights'],
      ['Vehicle / Incursion Records', String(stats.vehicleRelatedCount), 'Flights'],
      ['Average Detection Confidence (%)', String(stats.avgConfPct), 'CV'],
      ['Average ROT (s)', String(stats.avgRot), 'Occupancy'],
      ['P90 ROT (s)', String(stats.p90Rot), 'Occupancy'],
      ['Safety Alerts Total', String(stats.totalAlerts), 'Safety'],
      ['Safety Alerts Unresolved', String(stats.openAlerts), 'Safety'],
      ['Average Processing FPS', stats.avgFps.toFixed(1), 'Telemetry'],
      ['Average Inference Latency (ms)', String(stats.avgLatency), 'Telemetry'],
    ];
    const csv = rows
      .map((r) => r.map((c) => escapeCsvCell(String(c))).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `runwaypulse-analytics-${runwayFilter.replace(/\s+/g, '')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div>
          <h1 className="text-base font-semibold text-[#172033] dark:text-[#F1F5F9]">
            Detection &amp; Occupancy Analytics
          </h1>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Aggregated object detections, runway occupancy metrics, and live CV runtime telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>Date</span>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter analytics by UTC date"
              className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2 py-1 font-mono text-xs text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
            />
          </label>

          <select
            aria-label="Filter analytics by runway"
            value={runwayFilter}
            onChange={(e) => setRunwayFilter(e.target.value as RunwayFilter)}
            className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1 text-xs font-medium text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <option value="All">All Runways</option>
            <option value="RWY 27L">RWY 27L</option>
            <option value="RWY 09R">RWY 09R</option>
          </select>

          <select
            aria-label="Filter analytics by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
            className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1 text-xs font-medium text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <option value="All">All Sources</option>
            <option value="live">Live CV Only</option>
            <option value="demo">Demo Seed Only</option>
          </select>

          <button
            type="button"
            onClick={handleExportSummary}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#172033] transition hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
          >
            <Download className="h-3.5 w-3.5 text-[#2563EB]" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Stat Cards Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>Total Detections</span>
            <BarChart3 className="h-3.5 w-3.5 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {stats.totalRecords}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            {stats.liveCount} Live · {stats.demoCount} Demo
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>Aircraft / Vehicles</span>
            <Plane className="h-3.5 w-3.5 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {stats.aircraftCount}{' '}
            <span className="text-base text-[#64748B]">/ {stats.vehicleRelatedCount}</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            {stats.landings} Ldg · {stats.takeoffs} Dep
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>Mean Confidence</span>
            <Gauge className="h-3.5 w-3.5 text-[#0F9D91]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {stats.totalRecords > 0 ? `${stats.avgConfPct}%` : '—'}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            {stats.confBuckets.high} high (&ge;80%)
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>Runway Occupancy</span>
            <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {stats.rotSamples > 0 ? `${stats.avgRot}s` : '—'}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            P90: {stats.rotSamples > 0 ? `${stats.p90Rot}s` : '—'} ({stats.rotSamples} ops)
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>Incursion &amp; Safety</span>
            <ShieldAlert className="h-3.5 w-3.5 text-[#DC4444]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#DC4444] tabular-nums dark:text-[#F87171]">
            {stats.incursions}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            {stats.openAlerts} open / {stats.totalAlerts} total alerts
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            <span>CV Throughput</span>
            <Activity className="h-3.5 w-3.5 text-[#0F9D91]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#172033] tabular-nums dark:text-[#F1F5F9]">
            {stats.avgFps > 0 ? `${stats.avgFps.toFixed(1)}` : '—'}
            <span className="ml-1 text-xs font-normal text-[#64748B]">fps</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#64748B] tabular-nums">
            Avg latency: {stats.avgLatency > 0 ? `${stats.avgLatency} ms` : 'Awaiting stream'}
          </div>
        </div>
      </div>

      {/* Processing FPS & Latency Line Chart */}
      <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5 dark:border-[#1E293B]">
          <div>
            <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Processing FPS &amp; Inference Latency Over Time
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Live measurements from processed video or backend frames ({scopedTelemetry.length}/60 samples).
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#172033] dark:text-[#E2E8F0]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#2563EB]" />
              FPS
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[#172033] dark:text-[#E2E8F0]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0F9D91]" />
              Latency (ms)
            </span>
          </div>
        </div>

        {!chartGeometry ? (
          <div className="flex h-44 flex-col items-center justify-center rounded-md border border-dashed border-[#E2E8F0] bg-[#F4F6F9]/60 p-4 text-center dark:border-[#1E293B] dark:bg-[#17243A]/30">
            <Activity className="mb-2 h-5 w-5 text-[#64748B]" />
            <p className="text-xs font-medium text-[#172033] dark:text-[#E2E8F0]">
              No live inference telemetry captured in this session yet
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              Load and play a runway video in Live Monitor (or connect the FastAPI YOLO11m stream) to plot real FPS and inference latency samples.
            </p>
          </div>
        ) : (
          <div className="mt-3">
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              role="img"
              aria-label="Line chart of processing FPS and inference latency over session time"
              className="h-48 w-full"
            >
              {[0, 0.5, 1].map((frac) => {
                const y =
                  chartGeometry.padT + chartGeometry.plotH - frac * chartGeometry.plotH;
                const fpsTick = Math.round(frac * chartGeometry.maxFps);
                const latTick = Math.round(frac * chartGeometry.maxLat);
                return (
                  <g key={frac}>
                    <line
                      x1={chartGeometry.padL}
                      y1={y}
                      x2={chartGeometry.width - chartGeometry.padR}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={chartGeometry.padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="#2563EB"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {fpsTick}
                    </text>
                    <text
                      x={chartGeometry.width - chartGeometry.padR + 6}
                      y={y + 3}
                      textAnchor="start"
                      fill="#0F9D91"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {latTick}
                    </text>
                  </g>
                );
              })}

              {chartGeometry.coords.length > 1 && (
                <>
                  <polyline
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2"
                    points={chartGeometry.fpsPoints}
                  />
                  <polyline
                    fill="none"
                    stroke="#0F9D91"
                    strokeWidth="2"
                    strokeDasharray="4 2"
                    points={chartGeometry.latPoints}
                  />
                </>
              )}

              {chartGeometry.coords.map((c, idx) => (
                <g key={`${c.p.timestampUtc}-${idx}`}>
                  <circle cx={c.x} cy={c.yFps} r="2.5" fill="#2563EB">
                    <title>{`${c.p.timestampUtc} UTC · ${c.p.fps} fps`}</title>
                  </circle>
                  <circle cx={c.x} cy={c.yLat} r="2.5" fill="#0F9D91">
                    <title>{`${c.p.timestampUtc} UTC · ${c.p.latencyMs} ms`}</title>
                  </circle>
                </g>
              ))}

              <text
                x={chartGeometry.padL}
                y={chartGeometry.height - 6}
                textAnchor="start"
                fill="#64748B"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {chartGeometry.coords[0].p.timestampUtc} UTC
              </text>
              <text
                x={chartGeometry.width - chartGeometry.padR}
                y={chartGeometry.height - 6}
                textAnchor="end"
                fill="#64748B"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {chartGeometry.coords[chartGeometry.coords.length - 1].p.timestampUtc} UTC
              </text>
            </svg>
          </div>
        )}
      </section>

      {/* Bar Charts: ROT Histogram + Confidence & Safety Mix */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Runway Occupancy Distribution (ROT)
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Target SLA &le; 50s threshold to taxiway vacating
              </p>
            </div>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              n={stats.rotSamples}
            </span>
          </div>

          {stats.rotSamples === 0 ? (
            <div className="flex h-36 items-center justify-center rounded border border-dashed border-[#E2E8F0] text-xs text-[#64748B] dark:border-[#1E293B]">
              No ROT completion records match the selected filters.
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {stats.rotBuckets.map((bucket) => {
                const widthPct = Math.round((bucket.count / stats.maxRotBucket) * 100);
                return (
                  <div key={bucket.label} className="space-y-1">
                    <div className="flex justify-between font-mono text-xs tabular-nums">
                      <span className="text-[#172033] dark:text-[#E2E8F0]">{bucket.label}</span>
                      <span className="font-semibold text-[#64748B] dark:text-[#94A3B8]">
                        {bucket.count}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[#F4F6F9] dark:bg-[#17243A]">
                      <div
                        className="h-full rounded-sm transition-all"
                        style={{ width: `${widthPct}%`, backgroundColor: bucket.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Detection Confidence &amp; Event Mix
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Score bands across archived movements and safety alerts
              </p>
            </div>
            <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
          </div>

          <div className="space-y-3 pt-1">
            {[
              {
                label: 'High Confidence (>= 80%)',
                count: stats.confBuckets.high,
                total: Math.max(1, stats.totalRecords),
                color: '#16A36A',
              },
              {
                label: 'Medium Confidence (50–79%)',
                count: stats.confBuckets.med,
                total: Math.max(1, stats.totalRecords),
                color: '#2563EB',
              },
              {
                label: 'Low Confidence (< 50%)',
                count: stats.confBuckets.low,
                total: Math.max(1, stats.totalRecords),
                color: '#F59E0B',
              },
              {
                label: 'Safety / FOD / Wildlife Queue Events',
                count: stats.totalAlerts,
                total: Math.max(1, stats.totalRecords + stats.totalAlerts),
                color: '#DC4444',
              },
            ].map((item) => {
              const pct = Math.min(100, Math.round((item.count / item.total) * 100));
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#172033] dark:text-[#E2E8F0]">{item.label}</span>
                    <span className="font-mono font-semibold text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[#F4F6F9] dark:bg-[#17243A]">
                    <div
                      className="h-full rounded-sm transition-all"
                      style={{ width: `${pct}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
