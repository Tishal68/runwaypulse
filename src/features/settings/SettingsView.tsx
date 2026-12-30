import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Crosshair,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { RUNWAY_GEOMETRIES } from '../../data/seedData';
import {
  fetchModelStatus,
  testBackendConnection,
  type BackendModelStatus,
} from '../../services/backendClient';
import type {
  CalibrationPoint,
  ConnectionTestResult,
  DetectorSettings,
  MonitoringState,
  OperatingMode,
  OverlayConfig,
  RunwayCalibration,
  RunwayId,
} from '../../types/aviation';
import { DEFAULT_DETECTOR_SETTINGS } from '../../utils/cvTracker';
import {
  isInsecureRemoteHttp,
  safeParseJson,
  validateBackendUrl,
  validateRunwayCalibration,
} from '../../utils/validators';

export interface SystemDiagnosticSnapshot {
  activeRunway: RunwayId;
  operatingMode: OperatingMode;
  monitoringState: MonitoringState;
  backendUrl: string;
  latencyMs: number;
  fps: number;
  utcClock: string;
  buffers: {
    events: number;
    flights: number;
    alerts: number;
  };
}

interface SettingsViewProps {
  operatingMode: OperatingMode;
  onChangeMode: (mode: OperatingMode) => void;
  backendUrl: string;
  onSaveBackendUrl: (url: string) => void;
  testResult: ConnectionTestResult | null;
  modelStatus: BackendModelStatus | null;
  onUpdateBackendStatus: (
    result: ConnectionTestResult | null,
    modelStatus: BackendModelStatus | null
  ) => void;
  onResetSimulation: () => void;
  detectorSettings: DetectorSettings;
  onUpdateDetectorSettings: (next: DetectorSettings) => void;
  overlays?: OverlayConfig;
  onToggleOverlay?: (key: keyof OverlayConfig) => void;
  activeRunway?: RunwayId;
  onSelectRunway?: (runway: RunwayId) => void;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  diagnosticSnapshot?: SystemDiagnosticSnapshot;
}

type SettingsTab =
  | 'camera'
  | 'detection'
  | 'tracking'
  | 'runway'
  | 'display';

function parseDefaultCalibration(runway: RunwayId): RunwayCalibration {
  const geom = RUNWAY_GEOMETRIES[runway];
  const roiPoints: CalibrationPoint[] = geom.roiPolygon
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [xs, ys] = pair.split(',');
      return { x: Number(xs), y: Number(ys) };
    });
  return {
    roiPoints,
    tdzTop: { x: geom.tdzLine.x1, y: geom.tdzLine.y1 },
    tdzBottom: { x: geom.tdzLine.x2, y: geom.tdzLine.y2 },
  };
}

function readStoredCalibration(runway: RunwayId): {
  cal: RunwayCalibration;
  isCustom: boolean;
} {
  try {
    const raw = localStorage.getItem(`runwaypulse.cal.${runway}`);
    const parsed = validateRunwayCalibration(safeParseJson(raw));
    if (parsed) return { cal: parsed, isCustom: true };
  } catch {
    // Fallback below
  }
  return { cal: parseDefaultCalibration(runway), isCustom: false };
}

export function SettingsView({
  operatingMode,
  onChangeMode,
  backendUrl,
  onSaveBackendUrl,
  testResult,
  modelStatus,
  onUpdateBackendStatus,
  onResetSimulation,
  detectorSettings,
  onUpdateDetectorSettings,
  overlays,
  onToggleOverlay,
  activeRunway = 'RWY 27L',
  onSelectRunway,
  sidebarCollapsed = false,
  onToggleSidebar,
  darkMode = false,
  onToggleDarkMode,
  diagnosticSnapshot,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('camera');
  const [urlInput, setUrlInput] = useState(backendUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [calRefreshTick, setCalRefreshTick] = useState(0);

  const showInsecureHttpWarning = useMemo(() => isInsecureRemoteHttp(urlInput), [urlInput]);

  const storedCalibration = useMemo(
    () => {
      void calRefreshTick;
      return readStoredCalibration(activeRunway);
    },
    [activeRunway, calRefreshTick]
  );

  const handleSaveUrl = async () => {
    const res = validateBackendUrl(urlInput);
    if (!res.valid) {
      setUrlError(res.error ?? 'Invalid backend URL.');
      return;
    }
    setUrlError(null);
    onSaveBackendUrl(res.normalized);
    setUrlInput(res.normalized);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);

    setTesting(true);
    const [connRes, mStatus] = await Promise.all([
      testBackendConnection(res.normalized),
      fetchModelStatus(res.normalized),
    ]);
    onUpdateBackendStatus(connRes, mStatus);
    setTesting(false);
  };

  const handleResetRunwayCal = (runway: RunwayId) => {
    const defCal = parseDefaultCalibration(runway);
    try {
      localStorage.setItem(`runwaypulse.cal.${runway}`, JSON.stringify(defCal));
    } catch {
      // Ignore quota errors
    }
    setCalRefreshTick((t) => t + 1);
    window.dispatchEvent(
      new CustomEvent('runwaypulse:calibration-updated', { detail: { runway } })
    );
  };

  const handleCopyDiagnostics = async () => {
    const report = {
      capturedAtUtc: diagnosticSnapshot?.utcClock ?? new Date().toISOString().slice(11, 19),
      operatingMode,
      activeRunway: diagnosticSnapshot?.activeRunway ?? activeRunway,
      monitoringState: diagnosticSnapshot?.monitoringState ?? 'UNKNOWN',
      backendUrl,
      fps: diagnosticSnapshot?.fps ?? 0,
      latencyMs: diagnosticSnapshot?.latencyMs ?? 0,
      backendConnected: Boolean(testResult?.ok),
      modelLoaded: Boolean(modelStatus?.loaded),
      modelProvider: modelStatus?.provider ?? 'N/A',
      detectorSettings,
      buffers: diagnosticSnapshot?.buffers ?? null,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: typeof Camera }[] = [
    { id: 'camera', label: 'Camera Configuration', icon: Camera },
    { id: 'detection', label: 'Detection Settings', icon: SlidersHorizontal },
    { id: 'tracking', label: 'Tracking Settings', icon: Crosshair },
    { id: 'runway', label: 'Runway Configuration', icon: Compass },
    { id: 'display', label: 'Display Preferences', icon: Monitor },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-base font-semibold text-[#172033] dark:text-[#F1F5F9]">
              System &amp; CV Configuration
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Configure video sources, YOLO11m / TF.js detection thresholds, tracking stability, ROI geometry, and display preferences.
            </p>
          </div>
          {testResult && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                testResult.ok
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A36A] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
                  : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC4444] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#F87171]'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              <span className="font-mono">
                {testResult.ok
                  ? `FastAPI Online (${testResult.latencyMs ?? '—'}ms)`
                  : 'Backend Offline'}
              </span>
            </div>
          )}
        </div>

        {/* 5 Configuration Section Tabs */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="mt-4 flex flex-wrap gap-1.5 border-t border-[#E2E8F0] pt-3 dark:border-[#1E293B]"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-[#2563EB] bg-[#2563EB] text-[#FFFFFF]'
                    : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Camera Configuration */}
      {activeTab === 'camera' && (
        <section className="space-y-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div>
            <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Video Source &amp; Backend Connection
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Select whether frames are analyzed locally in browser (TF.js COCO-SSD + Motion) or streamed through your FastAPI ONNX/RTSP server.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => onChangeMode('simulation')}
              className={`rounded-lg border p-3.5 text-left transition ${
                operatingMode === 'simulation'
                  ? 'border-[#2563EB] bg-[#EFF6FF]/60 dark:border-[#3B82F6] dark:bg-[#1E3A8A]/25'
                  : 'border-[#E2E8F0] bg-[#F4F6F9]/50 hover:border-[#CBD5E1] dark:border-[#1E293B] dark:bg-[#17243A]/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#172033] dark:text-[#F1F5F9]">
                  Local Browser CV (Upload Video)
                </span>
                {operatingMode === 'simulation' && (
                  <span className="rounded bg-[#2563EB] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FFFFFF]">
                    ACTIVE
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Zero-backend mode. Upload MP4, WebM, MOV, or AVI files directly in Live Monitor; COCO-SSD loads lazily on demand.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onChangeMode('backend')}
              className={`rounded-lg border p-3.5 text-left transition ${
                operatingMode === 'backend'
                  ? 'border-[#0F9D91] bg-[#F0FDFA]/60 dark:border-[#14B8A6] dark:bg-[#134E4A]/30'
                  : 'border-[#E2E8F0] bg-[#F4F6F9]/50 hover:border-[#CBD5E1] dark:border-[#1E293B] dark:bg-[#17243A]/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#172033] dark:text-[#F1F5F9]">
                  Live FastAPI Backend (YOLO11m + RTSP)
                </span>
                {operatingMode === 'backend' && (
                  <span className="rounded bg-[#0F9D91] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FFFFFF]">
                    ACTIVE
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Routes frames or RTSP feeds to your Python FastAPI server running custom-trained YOLO11m (<code className="font-mono text-[11px]">best.onnx</code>), SAHI tiling, and WebSocket telemetry.
              </p>
            </button>
          </div>

          <div className="space-y-2 border-t border-[#E2E8F0] pt-4 dark:border-[#1E293B]">
            <label className="block text-xs font-medium text-[#172033] dark:text-[#E2E8F0]">
              FastAPI Inference &amp; RTSP Base URL
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="http://localhost:8000"
                className="flex-1 rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-3 py-1.5 font-mono text-xs text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
              />
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleSaveUrl()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-[#FFFFFF] transition hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : savedNotice ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {testing ? 'Testing...' : savedNotice ? 'Saved' : 'Save & Test Connection'}
              </button>
            </div>
            {urlError && (
              <p className="text-xs font-medium text-[#DC4444]" role="alert">
                {urlError}
              </p>
            )}
            {showInsecureHttpWarning && (
              <div className="flex items-start gap-2 rounded-md border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E] dark:border-[#78350F] dark:bg-[#451A03]/30 dark:text-[#FDE68A]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                <span>
                  Non-localhost <code className="font-mono">http://</code> endpoint detected. Use HTTPS/WSS in remote deployments to avoid browser mixed-content blocks.
                </span>
              </div>
            )}
          </div>

          {testResult && (
            <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/70 p-3 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/60">
              <div className="font-medium text-[#172033] dark:text-[#F1F5F9]">
                Connection Check: {testResult.message}
              </div>
              {testResult.endpoints && (
                <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                  <span
                    className={
                      testResult.endpoints.health
                        ? 'text-[#16A36A] dark:text-[#4ADE80]'
                        : 'text-[#DC4444] dark:text-[#F87171]'
                    }
                  >
                    /health: {testResult.endpoints.health ? 'OK' : 'FAIL'}
                  </span>
                  <span
                    className={
                      testResult.endpoints.flights
                        ? 'text-[#16A36A] dark:text-[#4ADE80]'
                        : 'text-[#DC4444] dark:text-[#F87171]'
                    }
                  >
                    /api/flights: {testResult.endpoints.flights ? 'OK' : 'FAIL'}
                  </span>
                  <span
                    className={
                      testResult.endpoints.alerts
                        ? 'text-[#16A36A] dark:text-[#4ADE80]'
                        : 'text-[#DC4444] dark:text-[#F87171]'
                    }
                  >
                    /api/alerts: {testResult.endpoints.alerts ? 'OK' : 'FAIL'}
                  </span>
                </div>
              )}
              {!testResult.ok &&
                typeof window !== 'undefined' &&
                window.location?.protocol === 'https:' && (
                  <p className="border-t border-[#E2E8F0] pt-2 text-[11px] text-[#64748B] dark:border-[#334155] dark:text-[#CBD5E1]">
                    Tip for Brave/Chrome on HTTPS sites: enable{' '}
                    <strong>Local network / localhost access</strong> in site permissions (or lower Brave Shields for localhost), run the UI locally at{' '}
                    <code className="font-mono">http://localhost:4173</code>, or expose FastAPI over HTTPS (e.g.,{' '}
                    <code className="font-mono">cloudflared tunnel --url http://localhost:8000</code>).
                  </p>
                )}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Detection Settings */}
      {activeTab === 'detection' && (
        <section className="space-y-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Object Detection Model &amp; Thresholds
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Tune classification sensitivity, non-max suppression IoU, and pixel-delta motion threshold.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateDetectorSettings(DEFAULT_DETECTOR_SETTINGS)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#1E293B] dark:bg-[#17243A] dark:text-[#E2E8F0]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Defaults
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="flex justify-between text-xs font-medium">
                <span className="text-[#172033] dark:text-[#E2E8F0]">Confidence Threshold</span>
                <span className="font-mono font-semibold text-[#2563EB] tabular-nums">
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
              <p className="text-[11px] text-[#64748B]">
                Minimum detection score required before rendering boxes or creating tracklets.
              </p>
            </div>

            <div className="space-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="flex justify-between text-xs font-medium">
                <span className="text-[#172033] dark:text-[#E2E8F0]">NMS IoU Threshold</span>
                <span className="font-mono font-semibold text-[#2563EB] tabular-nums">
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
              <p className="text-[11px] text-[#64748B]">
                Overlap suppression cutoff to merge duplicate overlapping bounding boxes.
              </p>
            </div>

            <div className="space-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="flex justify-between text-xs font-medium">
                <span className="text-[#172033] dark:text-[#E2E8F0]">Motion Diff Threshold</span>
                <span className="font-mono font-semibold text-[#2563EB] tabular-nums">
                  {detectorSettings.motionDiffThreshold}
                </span>
              </div>
              <input
                type="range"
                min="18"
                max="55"
                step="1"
                value={detectorSettings.motionDiffThreshold}
                onChange={(e) =>
                  onUpdateDetectorSettings({
                    ...detectorSettings,
                    motionDiffThreshold: Number(e.target.value),
                  })
                }
                className="w-full accent-[#2563EB]"
              />
              <p className="text-[11px] text-[#64748B]">
                Luminance delta cutoff used by the optical/frame-diff fallback detector.
              </p>
            </div>

            <div className="space-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <label className="block text-xs font-medium text-[#172033] dark:text-[#E2E8F0]">
                Browser CV Backbone (<code className="font-mono text-[11px]">@tensorflow-models/coco-ssd</code>)
              </label>
              <select
                value={detectorSettings.modelBase}
                onChange={(e) =>
                  onUpdateDetectorSettings({
                    ...detectorSettings,
                    modelBase: e.target.value as DetectorSettings['modelBase'],
                  })
                }
                className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#172033] focus:border-[#2563EB] focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
              >
                <option value="lite_mobilenet_v2">Lite MobileNet v2 (Faster FPS)</option>
                <option value="mobilenet_v2">MobileNet v2 (Higher Recall)</option>
              </select>
              <p className="text-[11px] text-[#64748B]">
                Used in Local CV mode; lazy-loaded only after video upload.
              </p>
            </div>
          </div>

          {/* Backend ONNX Model Status Card */}
          <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/70 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Backend ONNX / YOLO11m Inspector
              </span>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  modelStatus?.loaded
                    ? 'bg-[#F0FDF4] text-[#16A36A] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
                    : 'bg-[#FFFFFF] text-[#64748B] dark:bg-[#0F172A]'
                }`}
              >
                {modelStatus?.loaded ? 'ONNX LOADED' : 'STANDBY / UNTESTED'}
              </span>
            </div>
            {modelStatus ? (
              <div className="mt-2 grid grid-cols-1 gap-1.5 font-mono text-[11px] text-[#64748B] sm:grid-cols-2 dark:text-[#94A3B8]">
                <span>Model: {modelStatus.modelPath ?? 'N/A'}</span>
                <span>Provider: {modelStatus.provider ?? 'N/A'}</span>
                <span>Input Size: {modelStatus.inputSize.join('×')}</span>
                <span>
                  Eval mAP@50:{' '}
                  {modelStatus.evalReport?.map50 !== undefined
                    ? modelStatus.evalReport.map50.toFixed(3)
                    : 'N/A'}
                </span>
                <span className="sm:col-span-2">{modelStatus.scopeNote}</span>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-[#64748B]">
                Test the backend connection under Camera Configuration to inspect loaded YOLO11m ONNX weights and validation metrics.
              </p>
            )}
          </div>
        </section>
      )}

      {/* Tab 3: Tracking Settings */}
      {activeTab === 'tracking' && (
        <section className="space-y-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div>
            <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Track Persistence &amp; Incursion Confirmation
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Control multi-frame persistence filters before elevating conflict warnings and saving safety evidence.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3.5 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="flex justify-between text-xs font-medium">
                <span className="text-[#172033] dark:text-[#E2E8F0]">
                  Incursion Confirmation Frames
                </span>
                <span className="font-mono font-semibold text-[#2563EB] tabular-nums">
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
              <p className="text-[11px] text-[#64748B]">
                Consecutive detection cycles an object must persist inside a conflict zone before triggering an Incursion alert.
              </p>
            </div>

            <div className="flex flex-col justify-between rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/50 p-3.5 dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[#172033] dark:text-[#E2E8F0]">
                    Auto-Capture Incursion Frames
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    Automatically save annotated frame evidence into the FOD &amp; Wildlife safety queue when sustained runway conflict triggers.
                  </p>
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
                  aria-label="Auto-capture incursion frames"
                  className="mt-1 h-4 w-4 accent-[#2563EB]"
                />
              </div>
            </div>
          </div>

          {overlays && onToggleOverlay && (
            <div className="space-y-2 border-t border-[#E2E8F0] pt-4 dark:border-[#1E293B]">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Tracker Annotations
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onToggleOverlay('showTracks')}
                  aria-pressed={overlays.showTracks}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                    overlays.showTracks
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                      : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A]'
                  }`}
                >
                  Show Tracking IDs &amp; Labels
                </button>
                <button
                  type="button"
                  onClick={() => onToggleOverlay('showVectors')}
                  aria-pressed={overlays.showVectors}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                    overlays.showVectors
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                      : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] dark:border-[#1E293B] dark:bg-[#17243A]'
                  }`}
                >
                  Show Motion Vectors
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tab 4: Runway Configuration */}
      {activeTab === 'runway' && (
        <section className="space-y-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
                Runway Corridor &amp; ROI Geometry ({activeRunway})
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Inspect normalized ROI polygon vertices (<code className="font-mono text-[11px]">1000×562.5</code>), Touchdown Zone line, and homography calibration state.
              </p>
            </div>
            {onSelectRunway && (
              <div className="flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F4F6F9] p-0.5 dark:border-[#1E293B] dark:bg-[#17243A]">
                {(['RWY 27L', 'RWY 09R'] as const).map((rwy) => (
                  <button
                    key={rwy}
                    type="button"
                    onClick={() => onSelectRunway(rwy)}
                    className={`rounded px-2.5 py-1 font-mono text-xs font-semibold ${
                      activeRunway === rwy
                        ? 'bg-[#2563EB] text-[#FFFFFF]'
                        : 'text-[#64748B] hover:text-[#172033]'
                    }`}
                  >
                    {rwy}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-[#172033] dark:text-[#F1F5F9]">
                  ROI Polygon &amp; TDZ Line ({storedCalibration.isCustom ? 'Custom Saved' : 'Default'})
                </span>
                <button
                  type="button"
                  onClick={() => handleResetRunwayCal(activeRunway)}
                  className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset ROI Default
                </button>
              </div>
              <div className="space-y-1.5 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                <div>
                  Polygon Vertices:{' '}
                  <span className="text-[#172033] dark:text-[#E2E8F0]">
                    {storedCalibration.cal.roiPoints
                      .map((p) => `(${Math.round(p.x)},${Math.round(p.y)})`)
                      .join(' → ')}
                  </span>
                </div>
                <div>
                  TDZ Tripwire:{' '}
                  <span className="text-[#172033] dark:text-[#E2E8F0]">
                    ({Math.round(storedCalibration.cal.tdzTop.x)},{' '}
                    {Math.round(storedCalibration.cal.tdzTop.y)}) &ndash; (
                    {Math.round(storedCalibration.cal.tdzBottom.x)},{' '}
                    {Math.round(storedCalibration.cal.tdzBottom.y)})
                  </span>
                </div>
                <p className="pt-1 font-sans text-[11px]">
                  Drag handles directly on the Live Monitor canvas using the{' '}
                  <strong className="text-[#172033] dark:text-[#E2E8F0]">Edit ROI</strong>{' '}
                  button underneath the video viewport.
                </p>
              </div>
            </div>

            <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-[#172033] dark:text-[#F1F5F9]">
                  4-Point Camera Homography
                </span>
                <span className="rounded border border-[#FCD34D] bg-[#FFFBEB] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B45309] dark:border-[#78350F] dark:bg-[#451A03]/40 dark:text-[#FBBF24]">
                  UNCALIBRATED
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                Pixel displacement speeds (<code className="font-mono text-[11px]">px/s</code>) and 2D schematic coordinates remain uncalibrated until a 4-point runway meter-plane homography matrix is registered against fixed airfield landmarks on the FastAPI backend.
              </p>
              {overlays && onToggleOverlay && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleOverlay('showRoi')}
                    aria-pressed={overlays.showRoi}
                    className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                      overlays.showRoi
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B]'
                    }`}
                  >
                    Show ROI Polygon
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleOverlay('showTdz')}
                    aria-pressed={overlays.showTdz}
                    className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                      overlays.showTdz
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B]'
                    }`}
                  >
                    Show TDZ Reference Line
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Tab 5: Display Preferences & System Diagnostics */}
      {activeTab === 'display' && (
        <section className="space-y-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 dark:border-[#1E293B] dark:bg-[#0F172A]">
          <div>
            <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F1F5F9]">
              Display Preferences &amp; Session Maintenance
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Adjust appearance defaults, copy runtime diagnostics, or reset demo session buffers.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {onToggleDarkMode && (
              <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
                <div>
                  <div className="font-semibold text-[#172033] dark:text-[#F1F5F9]">
                    Interface Theme
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Light-first engineering theme recommended for bright control rooms.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
                >
                  {darkMode ? 'Dark Mode' : 'Light Mode'}
                </button>
              </div>
            )}

            {onToggleSidebar && (
              <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
                <div>
                  <div className="font-semibold text-[#172033] dark:text-[#F1F5F9]">
                    Navigation Rail Width
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Collapse sidebar labels on smaller 1366&times;768 screens to maximize video area.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
                >
                  {sidebarCollapsed ? 'Compact Rail' : 'Expanded Rail'}
                </button>
              </div>
            )}
          </div>

          {/* System Diagnostics */}
          <div className="rounded-md border border-[#E2E8F0] bg-[#F4F6F9]/60 p-3.5 text-xs dark:border-[#1E293B] dark:bg-[#17243A]/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#172033] dark:text-[#F1F5F9]">
                <Activity className="h-3.5 w-3.5 text-[#2563EB]" />
                System Diagnostics Snapshot
              </div>
              <button
                type="button"
                onClick={() => void handleCopyDiagnostics()}
                className="inline-flex items-center gap-1.5 rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0]"
              >
                {copiedDiag ? (
                  <Check className="h-3 w-3 text-[#16A36A]" />
                ) : (
                  <Copy className="h-3 w-3 text-[#64748B]" />
                )}
                {copiedDiag ? 'Copied JSON' : 'Copy Diagnostic Snapshot'}
              </button>
            </div>
            {diagnosticSnapshot && (
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-[#64748B] sm:grid-cols-4 dark:text-[#94A3B8]">
                <span>Runway: {diagnosticSnapshot.activeRunway}</span>
                <span>State: {diagnosticSnapshot.monitoringState}</span>
                <span>FPS: {diagnosticSnapshot.fps.toFixed(1)}</span>
                <span>Latency: {Math.round(diagnosticSnapshot.latencyMs)} ms</span>
                <span>Events: {diagnosticSnapshot.buffers.events}</span>
                <span>Flights: {diagnosticSnapshot.buffers.flights}</span>
                <span>Alerts: {diagnosticSnapshot.buffers.alerts}</span>
                <span>UTC: {diagnosticSnapshot.utcClock}</span>
              </div>
            )}
          </div>

          {/* Reset Session */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#FCA5A5] bg-[#FEF2F2]/60 p-3.5 text-xs dark:border-[#7F1D1D] dark:bg-[#450A0A]/25">
            <div>
              <div className="font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                Reset Session &amp; Demo Baseline
              </div>
              <p className="text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                Clears runtime detections, telemetry history, and custom thresholds back to initial demo seed data.
              </p>
            </div>
            {!confirmResetDemo ? (
              <button
                type="button"
                onClick={() => setConfirmResetDemo(true)}
                className="rounded-md border border-[#FCA5A5] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#DC4444] hover:bg-[#FEE2E2] dark:bg-[#17243A]"
              >
                Reset Data
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetSimulation();
                    setConfirmResetDemo(false);
                  }}
                  className="rounded-md bg-[#DC4444] px-3 py-1.5 font-medium text-[#FFFFFF] hover:bg-[#B91C1C]"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetDemo(false)}
                  className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[#64748B] dark:bg-[#0F172A]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
