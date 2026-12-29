import { useMemo, useState } from 'react';
import {
  BoxSelect,
  Compass,
  Minus,
  Pause,
  Play,
  Scan,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react';
import { RunwayViewport } from './RunwayViewport';
import type { DetectorEngineStatus } from '../../services/videoDetector';
import type {
  ActiveTrack,
  ConnectionState,
  DetectorSettings,
  FlightRecord,
  HazardAlert,
  LiveEvent,
  MonitoringState,
  OperatingMode,
  OverlayConfig,
  RiskAssessment,
  RunwayId,
  VideoSourceMeta,
} from '../../types/aviation';
import { DEFAULT_DETECTOR_SETTINGS } from '../../utils/cvTracker';
import { MAX_EVENTS_BUFFER } from '../../utils/runwayStore';
import { RunwaySchematic } from './RunwaySchematic';

interface LiveMonitorViewProps {
  runway: RunwayId;
  tracks: ActiveTrack[];
  events: LiveEvent[];
  eventsTruncated: boolean;
  overlays: OverlayConfig;
  onToggleOverlay: (key: keyof OverlayConfig) => void;
  movementsToday: number;
  lastRotSec: number;
  latencyMs: number;
  activeAlertsCount: number;
  operatingMode: OperatingMode;
  monitoringState: MonitoringState;
  backendUrl: string;
  connectionState: ConnectionState;
  engineStatus: DetectorEngineStatus;
  detectorSettings: DetectorSettings;
  onUpdateDetectorSettings: (next: DetectorSettings) => void;
  riskAssessment: RiskAssessment;
  onSwitchToSimulation: () => void;
  onOpenAlerts: () => void;
  onDetectionUpdate: (payload: {
    runway: RunwayId;
    tracks: ActiveTrack[];
    inferenceMs: number;
    fps: number;
    events: LiveEvent[];
    completions: FlightRecord[];
    engine: DetectorEngineStatus;
    risk: RiskAssessment;
    heartbeatMs?: number;
  }) => void;
  onVideoStatusChange: (payload: {
    runway: RunwayId;
    videoSource: VideoSourceMeta | null;
    videoPaused: boolean;
    videoBuffering: boolean;
  }) => void;
  onSnapshotCaptured: (record: FlightRecord) => void;
  onAutoIncursionAlert: (alert: HazardAlert) => void;
}

const SEVERITY_TEXT: Record<LiveEvent['severity'], { label: string; className: string }> = {
  info: {
    label: 'TRACK',
    className: 'text-[#2563EB] dark:text-[#60A5FA]',
  },
  success: {
    label: 'CLEAR',
    className: 'text-[#059669] dark:text-[#34D399]',
  },
  warning: {
    label: 'CAUTION',
    className: 'text-[#D97706] dark:text-[#FBBF24]',
  },
  critical: {
    label: 'ALERT',
    className: 'text-[#DC2626] dark:text-[#F87171]',
  },
};

export function LiveMonitorView({
  runway,
  tracks,
  events,
  eventsTruncated,
  overlays,
  onToggleOverlay,
  movementsToday,
  lastRotSec,
  latencyMs,
  activeAlertsCount,
  operatingMode,
  monitoringState,
  backendUrl,
  connectionState,
  engineStatus,
  detectorSettings,
  onUpdateDetectorSettings,
  riskAssessment,
  onSwitchToSimulation,
  onOpenAlerts,
  onDetectionUpdate,
  onVideoStatusChange,
  onSnapshotCaptured,
  onAutoIncursionAlert,
}: LiveMonitorViewProps) {
  const [tuningOpen, setTuningOpen] = useState(false);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [tickerFilter, setTickerFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [frozenEvents, setFrozenEvents] = useState<LiveEvent[] | null>(null);

  const displayedEvents = useMemo(() => {
    const source = frozenEvents ?? events;
    if (tickerFilter === 'all') return source;
    return source.filter((e) => e.severity === tickerFilter);
  }, [frozenEvents, events, tickerFilter]);

  const activeAircraftCount = tracks.filter((t) => t.objectClass === 'aircraft').length;
  const activeRotTrack = tracks.find((t) => t.objectClass === 'aircraft' && t.inRoi);
  const displayedRot = activeRotTrack ? activeRotTrack.rotSec : lastRotSec;
  const detectorLabel =
    engineStatus === 'backend_onnx'
      ? 'YOLO11m ONNX'
      : operatingMode === 'backend' && connectionState === 'connected'
      ? 'YOLO11m backend'
      : engineStatus === 'coco_ssd_ready'
      ? detectorSettings.modelBase === 'mobilenet_v2'
        ? 'COCO-SSD Accurate'
        : 'COCO-SSD Fast'
      : engineStatus === 'motion_fallback'
      ? 'Motion CV'
      : latencyMs > 0
      ? 'Loading model'
      : 'Standby';

  const hudToggles: Array<{
    key: keyof OverlayConfig;
    label: string;
    icon: typeof Scan;
  }> = [
    { key: 'showRoi', label: 'Runway ROI', icon: Scan },
    { key: 'showTdz', label: 'Dep / TDZ Line', icon: Minus },
    { key: 'showTracks', label: 'Track IDs', icon: BoxSelect },
    { key: 'showVectors', label: 'Motion Vector', icon: Compass },
  ];

  const isFeedLive = monitoringState === 'LOCAL_CV_LIVE' || monitoringState === 'BACKEND_LIVE';

  const riskBadge =
    riskAssessment.level === 'INCURSION'
      ? {
          label: 'INCURSION',
          icon: ShieldAlert,
          badgeClass:
            'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] dark:border-[#991B1B] dark:bg-[#7F1D1D]/40 dark:text-[#FCA5A5]',
          barClass: 'bg-[#DC2626]',
          textClass: 'text-[#DC2626] dark:text-[#F87171]',
        }
      : riskAssessment.level === 'CAUTION'
      ? {
          label: 'CAUTION',
          icon: TriangleAlert,
          badgeClass:
            'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] dark:border-[#92400E] dark:bg-[#78350F]/40 dark:text-[#FCD34D]',
          barClass: 'bg-[#D97706]',
          textClass: 'text-[#D97706] dark:text-[#FBBF24]',
        }
      : !isFeedLive
      ? {
          label: monitoringState === 'OFFLINE' ? 'OFFLINE' : 'STANDBY',
          icon: Minus,
          badgeClass:
            'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]',
          barClass: 'bg-[#94A3B8]',
          textClass: 'text-[#64748B] dark:text-[#94A3B8]',
        }
      : {
          label: 'CLEAR',
          icon: ShieldCheck,
          badgeClass:
            'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] dark:border-[#065F46] dark:bg-[#064E3B]/40 dark:text-[#6EE7B7]',
          barClass: 'bg-[#059669]',
          textClass: 'text-[#059669] dark:text-[#34D399]',
        };

  const RiskIcon = riskBadge.icon;
  const confirmTarget = Math.max(2, detectorSettings.incursionConfirmFrames);
  const persistenceRatio = Math.min(100, (riskAssessment.persistenceFrames / confirmTarget) * 100);

  return (
    <div className="space-y-5">
      {/* Page header row + HUD toggle controls (with non-shifting floating Tuning panel) */}
      <div className="relative flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Live Monitor
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8] sm:whitespace-nowrap">
            Real-time tracking, ROT &amp; incursion monitoring
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="font-mono font-medium text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap">
              {runway}
            </span>
          </p>
        </div>

        {/* Consolidated 2-group toolbar: Canvas Overlays | Operator Tuning */}
        <div
          className="flex flex-wrap items-center gap-1.5 lg:flex-nowrap"
          role="group"
          aria-label="Vector HUD overlay toggles"
        >
          {hudToggles.map((item) => {
            const Icon = item.icon;
            const enabled = overlays[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={enabled}
                onClick={() => onToggleOverlay(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  enabled
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] dark:border-[#3B82F6] dark:bg-[#1E293B] dark:text-[#93C5FD]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}

          <span className="mx-1 hidden sm:inline-block h-5 w-px bg-[#E2E8F0] dark:bg-[#334155]" aria-hidden="true" />

          <button
            type="button"
            aria-label="Detection Tuning"
            aria-expanded={tuningOpen}
            onClick={() => setTuningOpen((open) => !open)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              tuningOpen
                ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-[#60A5FA] dark:bg-[#1E3A8A] dark:text-[#DBEAFE]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Tuning
          </button>
        </div>

        {/* Floating non-layout-shifting Tuning popover */}
        {tuningOpen && (
          <section
            aria-label="Detection tuning controls"
            className="absolute right-0 top-full z-40 mt-2 w-[min(92vw,44rem)] rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] p-4 shadow-xl dark:border-[#334155] dark:bg-[#0F172A]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F1F5F9] dark:border-[#1E293B]">
              <div>
                <h2 className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Detection &amp; Incursion Debounce Tuning
                </h2>
                <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                  Adjust confidence, NMS suppression, and multi-frame confirmation without shifting layout.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateDetectorSettings(DEFAULT_DETECTOR_SETTINGS)}
                  className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] cursor-pointer whitespace-nowrap"
                >
                  Reset Defaults
                </button>
                <button
                  type="button"
                  onClick={() => setTuningOpen(false)}
                  aria-label="Close tuning panel"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  <span>Confidence</span>
                  <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                    {Math.round(detectorSettings.confidenceThreshold * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.85}
                  step={0.01}
                  value={detectorSettings.confidenceThreshold}
                  onChange={(e) =>
                    onUpdateDetectorSettings({
                      ...detectorSettings,
                      confidenceThreshold: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-[#2563EB] cursor-pointer"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  <span>NMS IoU</span>
                  <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                    {detectorSettings.nmsIouThreshold.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.75}
                  step={0.01}
                  value={detectorSettings.nmsIouThreshold}
                  onChange={(e) =>
                    onUpdateDetectorSettings({
                      ...detectorSettings,
                      nmsIouThreshold: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-[#2563EB] cursor-pointer"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  <span>Confirm Frames</span>
                  <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                    {detectorSettings.incursionConfirmFrames}f
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={1}
                  value={detectorSettings.incursionConfirmFrames}
                  onChange={(e) =>
                    onUpdateDetectorSettings({
                      ...detectorSettings,
                      incursionConfirmFrames: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-[#2563EB] cursor-pointer"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  <span>Motion Diff</span>
                  <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                    {detectorSettings.motionDiffThreshold}
                  </span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={55}
                  step={1}
                  value={detectorSettings.motionDiffThreshold}
                  onChange={(e) =>
                    onUpdateDetectorSettings({
                      ...detectorSettings,
                      motionDiffThreshold: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full accent-[#2563EB] cursor-pointer"
                />
              </label>

              <div>
                <span className="block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  CV Model Backbone
                </span>
                <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 dark:border-[#334155] dark:bg-[#0B1120]">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDetectorSettings({
                        ...detectorSettings,
                        modelBase: 'lite_mobilenet_v2',
                      })
                    }
                    className={`rounded px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      detectorSettings.modelBase === 'lite_mobilenet_v2'
                        ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]'
                    }`}
                  >
                    Fast
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDetectorSettings({
                        ...detectorSettings,
                        modelBase: 'mobilenet_v2',
                      })
                    }
                    className={`rounded px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      detectorSettings.modelBase === 'mobilenet_v2'
                        ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]'
                    }`}
                  >
                    Accurate
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 cursor-pointer dark:border-[#334155] dark:bg-[#0B1120]">
                <div>
                  <div className="text-[11px] font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                    Auto-Capture
                  </div>
                  <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                    Save incursion frames
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={detectorSettings.autoCaptureIncursions}
                  onChange={(e) =>
                    onUpdateDetectorSettings({
                      ...detectorSettings,
                      autoCaptureIncursions: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[#2563EB] cursor-pointer"
                />
              </label>
            </div>
          </section>
        )}
      </div>

      {/* Main split: Wide Video Viewport + Right Risk Matrix & Live Event Ticker */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
        <div className="xl:col-span-8 flex flex-col gap-4">
          <RunwayViewport
            runway={runway}
            tracks={tracks}
            overlays={overlays}
            operatingMode={operatingMode}
            backendUrl={backendUrl}
            connectionState={connectionState}
            detectorSettings={detectorSettings}
            onSwitchToSimulation={onSwitchToSimulation}
            onDetectionUpdate={onDetectionUpdate}
            onVideoStatusChange={onVideoStatusChange}
            onSnapshotCaptured={onSnapshotCaptured}
            onAutoIncursionAlert={onAutoIncursionAlert}
            selectedTrackId={selectedTrackId}
            onSelectTrack={setSelectedTrackId}
          />

          <RunwaySchematic
            runway={runway}
            tracks={tracks}
            monitoringState={monitoringState}
            selectedTrackId={selectedTrackId}
            onSelectTrack={setSelectedTrackId}
          />

          {/* KPI strip directly below the viewport */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
              <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Active Aircraft
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                {activeAircraftCount}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#2563EB] dark:text-[#60A5FA] tabular-nums whitespace-nowrap">
                {activeRotTrack
                  ? `${activeRotTrack.id} in ROI`
                  : latencyMs > 0 || tracks.length > 0
                  ? 'Scanning feed'
                  : 'Awaiting feed'}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
              <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                {activeRotTrack ? 'Live ROT (sec)' : 'Last ROT (sec)'}
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                {displayedRot > 0 ? displayedRot.toFixed(1) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#059669] dark:text-[#34D399] tabular-nums whitespace-nowrap">
                Target &le; 50.0s
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
              <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                Movements
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                {movementsToday}
              </div>
              <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                Archive entries
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]">
              <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                Inference Latency
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                {latencyMs.toFixed(1)}
                <span className="ml-0.5 text-[13px] font-normal text-[#64748B] dark:text-[#94A3B8]">
                  ms
                </span>
              </div>
              <div
                title={
                  detectorLabel === 'Standby'
                    ? 'TF.js COCO-SSD model lazy-loads only when a video is added'
                    : detectorLabel
                }
                className="mt-0.5 truncate font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]"
              >
                {detectorLabel}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAlerts}
              className="col-span-2 sm:col-span-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 text-left transition-colors hover:border-[#CBD5E1] dark:border-[#1E293B] dark:bg-[#0F172A] dark:hover:border-[#334155] cursor-pointer"
            >
              <div className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Active Alerts
              </div>
              <div
                className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                  activeAlertsCount > 0
                    ? 'text-[#DC2626] dark:text-[#F87171]'
                    : 'text-[#059669] dark:text-[#34D399]'
                }`}
              >
                {activeAlertsCount}
              </div>
              <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {activeAlertsCount > 0 ? 'View FOD & Wildlife' : 'All sectors clear'}
              </div>
            </button>
          </div>
        </div>

        {/* Right column: RIMCAS Risk Matrix + Live Event Ticker */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          <section
            aria-label="Runway risk and separation matrix"
            className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Runway Risk Matrix
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${riskBadge.badgeClass}`}
              >
                <RiskIcon className="h-3 w-3" aria-hidden="true" />
                {riskBadge.label}
              </span>
            </div>

            <p className="mt-2 text-[12px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
              {riskAssessment.reason}
            </p>

            <div className="mt-3 grid grid-cols-4 divide-x divide-[#F1F5F9] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] dark:divide-[#1E293B] dark:border-[#334155] dark:bg-[#0B1120]">
              <div className="px-2.5 py-2">
                <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Surface
                </div>
                <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {riskAssessment.surfaceAircraftCount}
                </div>
              </div>
              <div className="px-2.5 py-2">
                <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Airborne
                </div>
                <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {riskAssessment.airborneAircraftCount}
                </div>
              </div>
              <div className="px-2.5 py-2">
                <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Wildlife
                </div>
                <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {riskAssessment.wildlifeCount}
                </div>
              </div>
              <div className="px-2.5 py-2">
                <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Min Sep
                </div>
                <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {riskAssessment.minSeparationPct !== null
                    ? `${riskAssessment.minSeparationPct.toFixed(0)}%`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#64748B] dark:text-[#94A3B8]">
                  Alert Persistence Debounce
                </span>
                <span className={`font-mono font-medium tabular-nums ${riskBadge.textClass}`}>
                  {riskAssessment.persistenceFrames}/{confirmTarget} frames
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#1E293B]">
                <div
                  className={`h-full transition-all duration-150 ${riskBadge.barClass}`}
                  style={{ width: `${riskAssessment.persistenceFrames > 0 ? Math.max(12, persistenceRatio) : 0}%` }}
                />
              </div>
              {riskAssessment.conflictTrackIds.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  <span>Tracked pair:</span>
                  {riskAssessment.conflictTrackIds.map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setSelectedTrackId(selectedTrackId === tid ? null : tid)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                        selectedTrackId === tid
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#CBD5E1] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#E2E8F0]'
                      }`}
                    >
                      {tid}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section
            aria-label="Live event ticker"
            className="flex flex-col rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0F172A] overflow-hidden"
          >
            <div className="border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1E293B]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Live Event Ticker
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFrozenEvents(frozenEvents ? null : [...events])}
                    aria-pressed={Boolean(frozenEvents)}
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                      frozenEvents
                        ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] dark:border-[#92400E] dark:bg-[#78350F]/30 dark:text-[#FCD34D]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]'
                    }`}
                  >
                    {frozenEvents ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
                    {frozenEvents ? 'Resume' : 'Hold'}
                  </button>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {displayedEvents.length}{eventsTruncated ? `/${MAX_EVENTS_BUFFER}` : ''}
                  </span>
                </div>
              </div>

              <div className="mt-2 flex items-center gap-1" role="group" aria-label="Filter ticker severity">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'critical', label: 'Alert' },
                    { key: 'warning', label: 'Caution' },
                    { key: 'info', label: 'Track' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={tickerFilter === item.key}
                    onClick={() => setTickerFilter(item.key)}
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                      tickerFilter === item.key
                        ? 'bg-[#0F172A] text-white dark:bg-[#2563EB]'
                        : 'text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {eventsTruncated && (
              <div className="border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-1.5 text-[11px] text-[#92400E] dark:border-[#92400E]/60 dark:bg-[#78350F]/25 dark:text-[#FCD34D]">
                Showing newest {MAX_EVENTS_BUFFER} events (in-memory buffer cap reached).
              </div>
            )}

            <div className="console-scroll flex-1 max-h-[340px] overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
              {displayedEvents.length === 0 ? (
                <div className="px-4 py-8 text-center text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                  No events matching filter.
                </div>
              ) : (
                displayedEvents.map((evt) => {
                const isSystem = evt.trackId === 'SYSTEM';
                const sev = isSystem
                  ? {
                      label: 'SYSTEM',
                      className: 'text-[#64748B] dark:text-[#94A3B8]',
                    }
                  : SEVERITY_TEXT[evt.severity];
                return (
                  <div
                    key={evt.id}
                    className="px-4 py-3 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/45 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-mono font-semibold ${sev.className}`}>
                        {sev.label}
                      </span>
                      <span className="font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                        {evt.timestampUtc} UTC
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] leading-snug text-[#0F172A] dark:text-[#E2E8F0]">
                      {evt.message}
                    </p>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                      <span>{evt.trackId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{evt.runway}</span>
                    </div>
                  </div>
                );
              })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
