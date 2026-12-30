import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Eye,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ProvenanceBadge } from '../../components/ProvenanceBadge';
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
import { RunwaySchematic } from './RunwaySchematic';
import { RunwayViewport } from './RunwayViewport';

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
  fps?: number;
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

type EventFilter = 'all' | 'critical' | 'warning' | 'info';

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
  fps = 0,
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
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [tuningOpen, setTuningOpen] = useState(false);
  const [eventFilter, setEventFilter] = useState<EventFilter>('all');
  const [tickerHeld, setTickerHeld] = useState(false);
  const [heldEvents, setHeldEvents] = useState<LiveEvent[]>([]);
  const tuningPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedTrackId(null);
  }, [runway]);

  useEffect(() => {
    if (selectedTrackId && !tracks.some((t) => t.id === selectedTrackId)) {
      setSelectedTrackId(null);
    }
  }, [tracks, selectedTrackId]);

  useEffect(() => {
    if (!tuningOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (tuningPopoverRef.current && !tuningPopoverRef.current.contains(e.target as Node)) {
        setTuningOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [tuningOpen]);

  const counts = useMemo(() => {
    let aircraft = 0;
    let vehicle = 0;
    let wildlife = 0;
    let person = 0;
    let motion = 0;
    let confSum = 0;
    for (const t of tracks) {
      confSum += t.confidence;
      if (t.objectClass === 'aircraft') aircraft += 1;
      else if (t.objectClass === 'vehicle') vehicle += 1;
      else if (t.objectClass === 'wildlife') wildlife += 1;
      else if (t.objectClass === 'person') person += 1;
      else if (t.objectClass === 'motion') motion += 1;
    }
    const meanConf = tracks.length > 0 ? Math.round((confSum / tracks.length) * 100) : null;
    return { aircraft, vehicle, wildlife, person, motion, meanConf };
  }, [tracks]);

  const selectedTrack = useMemo(
    () => (selectedTrackId ? tracks.find((t) => t.id === selectedTrackId) ?? null : null),
    [tracks, selectedTrackId]
  );

  const displayedEvents = useMemo(() => {
    const source = tickerHeld ? heldEvents : events;
    if (eventFilter === 'all') return source;
    if (eventFilter === 'warning') {
      return source.filter((e) => e.severity === 'warning');
    }
    if (eventFilter === 'critical') {
      return source.filter((e) => e.severity === 'critical');
    }
    return source.filter((e) => e.severity === 'info' || e.severity === 'success');
  }, [tickerHeld, heldEvents, events, eventFilter]);

  const handleToggleTickerHold = () => {
    if (!tickerHeld) {
      setHeldEvents(events);
      setTickerHeld(true);
    } else {
      setTickerHeld(false);
    }
  };

  const isBackendOffline =
    operatingMode === 'backend' &&
    (connectionState === 'offline' || monitoringState === 'OFFLINE');

  const statusBadge =
    riskAssessment.level === 'INCURSION'
      ? {
          text: 'INCURSION',
          cls: 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]',
        }
      : riskAssessment.level === 'CAUTION'
        ? {
            text: 'CAUTION',
            cls: 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]',
          }
        : tracks.length > 0
          ? {
              text: 'OCCUPIED',
              cls: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]',
            }
          : {
              text: 'CLEAR',
              cls: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]',
            };

  return (
    <div className="space-y-3">
      {isBackendOffline && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-3.5 py-2 text-xs text-[#92400E] dark:border-[#78350F] dark:bg-[#451A03]/30 dark:text-[#FDE68A]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              Backend server unreachable at{' '}
              <code className="rounded bg-[#FFFFFF]/80 px-1 py-0.5 font-mono text-[11px] dark:bg-[#0F172A]">
                {backendUrl}
              </code>
              . Upload local video to test client CV or switch to Local CV mode.
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchToSimulation}
            className="rounded border border-[#F59E0B] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#92400E] transition hover:bg-[#FEF3C7] dark:bg-[#17243A] dark:text-[#FDE68A]"
          >
            Switch to Local CV
          </button>
        </div>
      )}

      {riskAssessment.level === 'INCURSION' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC4444]" />
            <span className="font-semibold">Runway Incursion Risk:</span>
            <span>{riskAssessment.reason}</span>
          </div>
          <button
            type="button"
            onClick={onOpenAlerts}
            className="rounded border border-[#FCA5A5] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#DC4444] transition hover:bg-[#FEE2E2] dark:bg-[#17243A]"
          >
            Review Safety Queue ({activeAlertsCount})
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left Column: Overlay Strip + Video + Controls + 2D Plan View */}
        <div className="min-w-0 space-y-3">
          <div className="relative flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                <Eye className="h-3.5 w-3.5" />
                Overlays
              </span>
              {(
                [
                  ['showRoi', 'Runway ROI'],
                  ['showTdz', 'TDZ Line'],
                  ['showTracks', 'Tracking IDs'],
                  ['showVectors', 'Motion Vectors'],
                ] as const
              ).map(([key, label]) => {
                const active = overlays[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onToggleOverlay(key)}
                    aria-pressed={active}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                        : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2" ref={tuningPopoverRef}>
              <ProvenanceBadge source={operatingMode === 'backend' ? 'backend' : 'local_cv'} />
              <button
                type="button"
                onClick={() => setTuningOpen((v) => !v)}
                aria-expanded={tuningOpen}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  tuningOpen
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#172033] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tuning
              </button>

              {tuningOpen && (
                <div
                  role="dialog"
                  aria-label="Quick Detection Tuning"
                  className="absolute right-0 top-[calc(100%+6px)] z-40 w-80 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 shadow-lg dark:border-[#1E293B] dark:bg-[#0F172A]"
                >
                  <div className="mb-2.5 flex items-center justify-between border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
                    <span className="text-xs font-semibold text-[#172033] dark:text-[#F1F5F9]">
                      Detector Thresholds
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateDetectorSettings(DEFAULT_DETECTOR_SETTINGS)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#172033] dark:hover:bg-[#17243A]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setTuningOpen(false)}
                        aria-label="Close tuning popover"
                        className="rounded p-0.5 text-[#64748B] hover:bg-[#F4F6F9]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 text-xs">
                    <label className="block">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#64748B]">Confidence Threshold</span>
                        <span className="font-mono font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                          {Math.round(detectorSettings.confidenceThreshold * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.15"
                        max="0.85"
                        step="0.05"
                        value={detectorSettings.confidenceThreshold}
                        onChange={(e) =>
                          onUpdateDetectorSettings({
                            ...detectorSettings,
                            confidenceThreshold: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#2563EB]"
                      />
                    </label>

                    <label className="block">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#64748B]">NMS IoU Threshold</span>
                        <span className="font-mono font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                          {detectorSettings.nmsIouThreshold.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.20"
                        max="0.75"
                        step="0.05"
                        value={detectorSettings.nmsIouThreshold}
                        onChange={(e) =>
                          onUpdateDetectorSettings({
                            ...detectorSettings,
                            nmsIouThreshold: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#2563EB]"
                      />
                    </label>

                    <label className="block">
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#64748B]">Incursion Confirm Frames</span>
                        <span className="font-mono font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                          {detectorSettings.incursionConfirmFrames} frames
                        </span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="8"
                        step="1"
                        value={detectorSettings.incursionConfirmFrames}
                        onChange={(e) =>
                          onUpdateDetectorSettings({
                            ...detectorSettings,
                            incursionConfirmFrames: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#2563EB]"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>

          <RunwayViewport
            runway={runway}
            tracks={tracks}
            overlays={overlays}
            operatingMode={operatingMode}
            backendUrl={backendUrl}
            connectionState={connectionState}
            detectorSettings={detectorSettings}
            onSwitchToSimulation={onSwitchToSimulation}
            selectedTrackId={selectedTrackId}
            onSelectTrack={setSelectedTrackId}
            onDetectionUpdate={onDetectionUpdate}
            onVideoStatusChange={onVideoStatusChange}
            onSnapshotCaptured={onSnapshotCaptured}
            onAutoIncursionAlert={onAutoIncursionAlert}
          />

          <RunwaySchematic
            runway={runway}
            tracks={tracks}
            riskLevel={riskAssessment.level}
            selectedTrackId={selectedTrackId}
            onSelectTrack={setSelectedTrackId}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-[11px] text-[#64748B] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Engine:{' '}
                <strong className="font-mono text-[#172033] dark:text-[#E2E8F0]">
                  {operatingMode === 'backend' || engineStatus === 'backend_onnx'
                    ? 'FastAPI YOLO11m'
                    : engineStatus === 'coco_ssd_ready'
                      ? 'TF.js COCO-SSD'
                      : engineStatus === 'initializing'
                        ? 'Initializing CV...'
                        : 'Motion Fallback'}
                </strong>
              </span>
              <span>
                Recorded Flights:{' '}
                <strong className="font-mono tabular-nums text-[#172033] dark:text-[#E2E8F0]">
                  {movementsToday}
                </strong>
              </span>
              <span>
                Unresolved Alerts:{' '}
                <strong className="font-mono tabular-nums text-[#172033] dark:text-[#E2E8F0]">
                  {activeAlertsCount}
                </strong>
              </span>
            </div>
            <span className="font-mono text-[10px]">
              Speed &amp; ROT are pixel-derived estimates until homography calibration
            </span>
          </div>
        </div>

        {/* Right Column: Detection Information Panel + Event Log */}
        <aside className="flex min-w-0 flex-col gap-3">
          <section
            aria-label="Real-time detection telemetry"
            className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5 dark:border-[#1E293B]">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#172033] dark:text-[#F1F5F9]">
                  Detection Telemetry
                </h2>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Active frame inference summary
                </p>
              </div>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${statusBadge.cls}`}
              >
                {statusBadge.text}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Aircraft
                </div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[#2563EB] tabular-nums dark:text-[#60A5FA]">
                  {counts.aircraft}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Vehicles
                </div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[#F59E0B] tabular-nums dark:text-[#FBBF24]">
                  {counts.vehicle}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Wildlife / Motion
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-lg font-semibold tabular-nums">
                  <span className="text-[#0F9D91] dark:text-[#2DD4BF]">{counts.wildlife}</span>
                  <span className="text-xs text-[#64748B]">/</span>
                  <span className="text-[#64748B]">{counts.motion}</span>
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Mean Confidence
                </div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                  {counts.meanConf !== null ? `${counts.meanConf}%` : '—'}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Processing FPS
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                  {fps > 0 ? `${fps.toFixed(1)} fps` : '—'}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-2 dark:border-[#1E293B] dark:bg-[#17243A]">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  Latency / Last ROT
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-[#172033] tabular-nums dark:text-[#E2E8F0]">
                  {latencyMs > 0 ? `${Math.round(latencyMs)} ms` : '—'}
                  <span className="mx-1 text-[#94A3B8]">·</span>
                  {lastRotSec > 0 ? `${lastRotSec}s` : '—'}
                </div>
              </div>
            </div>

            <div className="mt-3.5 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Active Tracking IDs ({tracks.length})
                </span>
                {counts.person > 0 && (
                  <span className="font-mono text-[10px] text-[#64748B]">
                    Personnel: {counts.person}
                  </span>
                )}
              </div>

              {tracks.length === 0 ? (
                <p className="rounded-md border border-dashed border-[#E2E8F0] bg-[#F4F6F9]/60 px-3 py-2.5 text-center text-[11px] text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A]/40 dark:text-[#94A3B8]">
                  Awaiting video frames or live telemetry.
                </p>
              ) : (
                <div className="console-scroll max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                  {tracks.map((t) => {
                    const isSelected = selectedTrackId === t.id;
                    const dotColor = t.incursionAlert
                      ? 'bg-[#DC4444]'
                      : t.objectClass === 'aircraft'
                        ? 'bg-[#2563EB]'
                        : t.objectClass === 'vehicle'
                          ? 'bg-[#F59E0B]'
                          : t.objectClass === 'wildlife'
                            ? 'bg-[#0F9D91]'
                            : 'bg-[#64748B]';
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTrackId(isSelected ? null : t.id)}
                        className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                          isSelected
                            ? 'border-[#2563EB] bg-[#EFF6FF] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/35'
                            : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#0F172A] dark:hover:bg-[#17243A]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                          <span className="font-mono font-semibold text-[#172033] dark:text-[#F1F5F9]">
                            {t.id}
                          </span>
                          <span className="truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {t.callsign || t.aircraftType}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className="rounded bg-[#F4F6F9] px-1.5 py-0.5 text-[10px] text-[#64748B] dark:bg-[#17243A] dark:text-[#94A3B8]">
                            {t.phase}
                          </span>
                          <span className="font-semibold text-[#172033] dark:text-[#E2E8F0]">
                            {Math.round(t.confidence * 100)}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedTrack && (
                <div className="mt-2.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF]/60 p-2.5 text-[11px] dark:border-[#1E3A8A] dark:bg-[#1E3A8A]/25">
                  <div className="mb-1 flex items-center justify-between font-mono font-semibold text-[#172033] dark:text-[#F1F5F9]">
                    <span>
                      {selectedTrack.id} · {selectedTrack.callsign || selectedTrack.aircraftType}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTrackId(null)}
                      className="text-[#64748B] hover:text-[#172033]"
                      aria-label="Clear selected track"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                    <span>Phase: {selectedTrack.phase}</span>
                    <span>Zone: {selectedTrack.inRoi ? 'INSIDE ROI' : 'OUTSIDE ROI'}</span>
                    <span>Est Speed: ~{Math.round(selectedTrack.speedKt)} px/s</span>
                    <span>ROT Timer: {selectedTrack.rotSec}s</span>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section
            aria-label="Detection event stream"
            className="flex min-h-0 flex-1 flex-col rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 dark:border-[#1E293B] dark:bg-[#0F172A]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2 dark:border-[#1E293B]">
              <div className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-[#2563EB]" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#172033] dark:text-[#F1F5F9]">
                  Event Log
                </h2>
              </div>
              <button
                type="button"
                onClick={handleToggleTickerHold}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                  tickerHeld
                    ? 'border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03]/40 dark:text-[#FBBF24]'
                    : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]'
                }`}
              >
                {tickerHeld ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
                {tickerHeld ? 'Resume' : 'Pause'}
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              {(
                [
                  ['all', 'All'],
                  ['critical', 'Alert'],
                  ['warning', 'Caution'],
                  ['info', 'Track'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEventFilter(key)}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition ${
                    eventFilter === key
                      ? 'bg-[#2563EB] text-[#FFFFFF]'
                      : 'bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:bg-[#17243A] dark:text-[#94A3B8]'
                  }`}
                >
                  {label}
                </button>
              ))}
              {eventsTruncated && (
                <span className="ml-auto font-mono text-[9px] text-[#64748B]">
                  Buffer capped (200)
                </span>
              )}
            </div>

            <div className="console-scroll mt-2.5 max-h-64 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {displayedEvents.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  No events recorded for this filter.
                </p>
              ) : (
                displayedEvents.map((ev) => {
                  const badgeCls =
                    ev.severity === 'critical'
                      ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40'
                      : ev.severity === 'warning'
                        ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40'
                        : ev.severity === 'success'
                          ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40'
                          : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8]';
                  return (
                    <div
                      key={ev.id}
                      className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 px-2.5 py-1.5 text-[11px] dark:border-[#1E293B] dark:bg-[#17243A]/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${badgeCls}`}
                        >
                          {ev.trackId}
                        </span>
                        <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                          {ev.timestampUtc} UTC
                        </span>
                      </div>
                      <p className="mt-1 text-[#172033] dark:text-[#E2E8F0]">{ev.message}</p>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
