import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Loader2,
  RefreshCw,
  Server,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  fetchModelStatus,
  testBackendConnection,
  type BackendModelStatus,
} from '../../services/backendClient';
import type {
  ConnectionTestResult,
  DetectorSettings,
  MonitoringState,
  OperatingMode,
  RunwayId,
} from '../../types/aviation';
import { DEFAULT_DETECTOR_SETTINGS } from '../../utils/cvTracker';
import { isInsecureRemoteHttp, validateBackendUrl } from '../../utils/validators';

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
  diagnosticSnapshot?: SystemDiagnosticSnapshot;
}

type SettingsTab = 'connection' | 'tuning' | 'diagnostics';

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
  diagnosticSnapshot,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('connection');
  const [urlInput, setUrlInput] = useState(backendUrl);
  const [testing, setTesting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const handleSaveAndTest = async () => {
    const check = validateBackendUrl(urlInput);
    if (!check.valid) {
      setValidationError(check.error ?? 'Invalid URL');
      onUpdateBackendStatus(null, null);
      return;
    }
    setValidationError(null);
    onSaveBackendUrl(check.normalized);
    setTesting(true);
    const res = await testBackendConnection(check.normalized);
    const mStatus = res.ok ? await fetchModelStatus(check.normalized) : null;
    setTesting(false);
    onUpdateBackendStatus(res, mStatus);
  };

  const handleCopyDiagnostic = () => {
    if (!navigator.clipboard) return;
    const payload = {
      timestampUtc: diagnosticSnapshot?.utcClock ?? new Date().toISOString().slice(11, 19),
      activeRunway: diagnosticSnapshot?.activeRunway ?? 'RWY 27L',
      operatingMode,
      monitoringState: diagnosticSnapshot?.monitoringState ?? 'UNKNOWN',
      backendUrl,
      connectionOk: testResult?.ok ?? null,
      latencyMs: diagnosticSnapshot?.latencyMs ?? 0,
      fps: diagnosticSnapshot?.fps ?? 0,
      onnxLoaded: modelStatus?.loaded ?? null,
      onnxProvider: modelStatus?.provider ?? null,
      onnxModelPath: modelStatus?.modelPath ?? null,
      detectorSettings,
      buffers: diagnosticSnapshot?.buffers ?? null,
    };
    void navigator.clipboard.writeText(JSON.stringify(payload, null, 2)).then(() => {
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 1800);
    }).catch(() => {});
  };

  const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Server }> = [
    { id: 'connection', label: 'Connection & Mode', icon: Server },
    { id: 'tuning', label: 'Model & CV Tuning', icon: SlidersHorizontal },
    { id: 'diagnostics', label: 'Calibration & Diagnostics', icon: Activity },
  ];

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Settings
          </h1>
          <p className="mt-0.5 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            Configure the dual-mode CV engine, FastAPI + YOLO11m ONNX connector, calibration, and diagnostics.
          </p>
        </div>
      </div>

      {/* Segmented Settings Tabs */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1 dark:border-[#1E293B] dark:bg-[#0F172A]"
        role="tablist"
        aria-label="Settings sections"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F172A] text-white dark:bg-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Connection & Mode */}
      {activeTab === 'connection' && (
        <div className="space-y-5" role="tabpanel">
          <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Video &amp; Telemetry Mode
            </h2>
            <p className="mt-1 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
              Choose standalone browser CV or stream video frames/RTSP telemetry through your FastAPI + YOLO11m ONNX server.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onChangeMode('simulation')}
                aria-pressed={operatingMode === 'simulation'}
                className={`rounded-md border p-4 text-left transition-colors cursor-pointer ${
                  operatingMode === 'simulation'
                    ? 'border-[#2563EB] bg-[#EFF6FF] dark:border-[#3B82F6] dark:bg-[#1E293B]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#0B1120] dark:hover:bg-[#1E293B]/60'
                }`}
              >
                <div className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Local Video CV (Browser)
                </div>
                <p className="mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                  Runs real-time TensorFlow.js COCO-SSD (with motion fallback) directly on any uploaded MP4, WebM, MOV, M4V, or MKV clip.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onChangeMode('backend')}
                aria-pressed={operatingMode === 'backend'}
                className={`rounded-md border p-4 text-left transition-colors cursor-pointer ${
                  operatingMode === 'backend'
                    ? 'border-[#2563EB] bg-[#EFF6FF] dark:border-[#3B82F6] dark:bg-[#1E293B]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#0B1120] dark:hover:bg-[#1E293B]/60'
                }`}
              >
                <div className="text-[13px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Live FastAPI Backend
                </div>
                <p className="mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                  Routes uploaded videos &amp; RTSP telemetry through your FastAPI + YOLO11m ONNX instance with WebSocket sync.
                </p>
              </button>
            </div>
          </section>

          <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" aria-hidden="true" />
              <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                FastAPI Backend Connector
              </h2>
            </div>

            <div className="mt-4">
              <label
                htmlFor="backend-api-url"
                className="block text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]"
              >
                Backend API URL
              </label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                <input
                  id="backend-api-url"
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setValidationError(null);
                  }}
                  placeholder="http://127.0.0.1:8000"
                  className="flex-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 font-mono text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={handleSaveAndTest}
                  disabled={testing}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1E293B] disabled:opacity-60 dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  {testing && <Loader2 className="h-4 w-4 animate-spin" />}
                  {testing ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
              {validationError && (
                <p className="mt-2 text-[12px] text-[#DC2626] dark:text-[#F87171]">
                  {validationError}
                </p>
              )}
              {!validationError && isInsecureRemoteHttp(urlInput) && (
                <div className="mt-2.5 flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12px] text-[#92400E] dark:border-[#92400E]/60 dark:bg-[#78350F]/25 dark:text-[#FCD34D]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Plaintext <span className="font-mono">http://</span> detected for a non-localhost host. Prefer{' '}
                    <span className="font-mono">https://</span> (and <span className="font-mono">wss://</span>) for remote airside monitoring backends.
                  </span>
                </div>
              )}
            </div>

            {testResult && (
              <div
                role="status"
                className={`mt-4 flex items-start gap-2.5 rounded-md border p-3 text-[12px] ${
                  testResult.ok
                    ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] dark:border-[#065F46] dark:bg-[#064E3B]/30 dark:text-[#6EE7B7]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] dark:border-[#991B1B] dark:bg-[#7F1D1D]/30 dark:text-[#FCA5A5]'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            {modelStatus && (
              <div className="mt-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12px] dark:border-[#334155] dark:bg-[#0B1120]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    ONNX Detector: {modelStatus.loaded ? 'Loaded' : 'Unavailable'}
                  </span>
                  {modelStatus.provider && (
                    <span className="rounded bg-[#DBEAFE] px-1.5 py-0.5 font-mono text-[11px] text-[#1D4ED8] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]">
                      {modelStatus.provider}
                    </span>
                  )}
                </div>
                {modelStatus.modelPath && (
                  <div className="mt-1 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8] break-all">
                    {modelStatus.modelPath} ({modelStatus.inputSize[0]}×{modelStatus.inputSize[1]})
                  </div>
                )}
                {modelStatus.evalReport && (
                  <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[11px] text-[#0F172A] dark:text-[#E2E8F0]">
                    {typeof modelStatus.evalReport.map50 === 'number' && (
                      <span>mAP@50: {(modelStatus.evalReport.map50 * 100).toFixed(2)}%</span>
                    )}
                    {typeof modelStatus.evalReport.map50_95 === 'number' && (
                      <span>mAP@50-95: {(modelStatus.evalReport.map50_95 * 100).toFixed(2)}%</span>
                    )}
                    {modelStatus.evalReport.split && (
                      <span className="text-[#64748B] dark:text-[#94A3B8]">
                        split: {modelStatus.evalReport.split}
                      </span>
                    )}
                  </div>
                )}
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  {modelStatus.scopeNote}
                </p>
              </div>
            )}

            <div className="mt-5 border-t border-[#E2E8F0] pt-4 dark:border-[#1E293B]">
              <h3 className="text-[12px] font-semibold text-[#0F172A] dark:text-[#E2E8F0]">
                Expected Backend Endpoints
              </h3>
              <dl className="mt-2.5 space-y-2 font-mono text-[12px]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /api/stream</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    MJPEG annotated runway video stream
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">WS /ws/telemetry</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Real-time Track IDs, ROT timers, latency, FPS
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /api/flights</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Archived flight movements JSON array
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /api/alerts</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    FOD, wildlife, and incursion alert records
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">POST /api/runways/:id/calibrate</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    4-point DLT homography calibration (pixel → meters)
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /api/adsb/nearby</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Optional ADS-B feed (dump1090 / OpenSky)
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /api/model/status</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    ONNX model readiness, provider, eval metrics &amp; classes
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">POST /api/detect/image</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Run real YOLO11m ONNX (+ optional SAHI) on an uploaded frame
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-[#2563EB] dark:text-[#60A5FA]">GET /metrics</dt>
                  <dd className="font-sans text-[#64748B] dark:text-[#94A3B8]">
                    Prometheus telemetry, FPS, latency &amp; WS metrics
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      )}

      {/* Tab 2: Model & CV Tuning */}
      {activeTab === 'tuning' && (
        <section
          role="tabpanel"
          className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                CV Detector Accuracy &amp; Debounce Defaults
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Saved locally and synced immediately with the Live Monitor Tuning popover.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateDetectorSettings(DEFAULT_DETECTOR_SETTINGS)}
              className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:text-[#0F172A] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] cursor-pointer whitespace-nowrap"
            >
              Restore Defaults
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                <span>Minimum Confidence</span>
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
              <div className="flex items-center justify-between text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                <span>NMS IoU Suppression</span>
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
              <div className="flex items-center justify-between text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                <span>Incursion Confirmation Frames</span>
                <span className="font-mono tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                  {detectorSettings.incursionConfirmFrames} frames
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
              <div className="flex items-center justify-between text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                <span>Motion Difference Threshold</span>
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
              <span className="block text-[12px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                Browser COCO-SSD Backbone
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-1 dark:border-[#334155] dark:bg-[#0B1120]">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDetectorSettings({ ...detectorSettings, modelBase: 'lite_mobilenet_v2' })
                  }
                  className={`rounded px-2 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                    detectorSettings.modelBase === 'lite_mobilenet_v2'
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]'
                  }`}
                >
                  Fast (MobileNet Lite)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDetectorSettings({ ...detectorSettings, modelBase: 'mobilenet_v2' })
                  }
                  className={`rounded px-2 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                    detectorSettings.modelBase === 'mobilenet_v2'
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]'
                  }`}
                >
                  Accurate (MobileNet v2)
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 cursor-pointer dark:border-[#334155] dark:bg-[#0B1120]">
              <div>
                <div className="text-[12px] font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  Auto-Capture Confirmed Incursions
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Saves timestamped JPEG evidence to Archive &amp; Safety Queue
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

      {/* Tab 3: Calibration & System Diagnostics */}
      {activeTab === 'diagnostics' && (
        <div className="space-y-5" role="tabpanel">
          <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  Camera Homography &amp; Calibration Status
                </h2>
              </div>
              <span className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 font-mono text-[10px] font-medium text-[#B45309] dark:border-[#92400E] dark:bg-[#78350F]/30 dark:text-[#FCD34D]">
                UNCALIBRATED · PIXEL ESTIMATE
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              Pixel-space velocity and TDZ offsets are estimates until 4-point runway geometry control points are mapped via{' '}
              <span className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">POST /api/runways/:id/calibrate</span>. Use <strong>Edit ROI</strong> on Live Monitor to align screen-space ROI &amp; Dep/TDZ tripwires locally.
            </p>
          </section>

          <section className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  System Diagnostics Snapshot
                </h2>
                <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                  Copy sanitized state, model provider, and buffer metrics for troubleshooting or QA reports.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyDiagnostic}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] whitespace-nowrap cursor-pointer"
              >
                {copiedDiag ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedDiag ? 'Copied Diagnostics' : 'Copy Diagnostic Snapshot'}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono text-[12px] tabular-nums">
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#334155] dark:bg-[#0B1120]">
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">State</div>
                <div className="mt-0.5 font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {diagnosticSnapshot?.monitoringState ?? 'STANDBY'}
                </div>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#334155] dark:bg-[#0B1120]">
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Active Runway</div>
                <div className="mt-0.5 font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {diagnosticSnapshot?.activeRunway ?? 'RWY 27L'}
                </div>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#334155] dark:bg-[#0B1120] min-w-0">
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">ONNX Provider</div>
                <div
                  title={modelStatus?.provider ?? 'N/A'}
                  className="mt-0.5 truncate font-semibold text-[11px] sm:text-[12px] text-[#0F172A] dark:text-[#F8FAFC]"
                >
                  {modelStatus?.provider ?? 'N/A'}
                </div>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#334155] dark:bg-[#0B1120]">
                <div className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">Ring Buffers</div>
                <div className="mt-0.5 font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  E{diagnosticSnapshot?.buffers.events ?? 0} F{diagnosticSnapshot?.buffers.flights ?? 0} A{diagnosticSnapshot?.buffers.alerts ?? 0}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-[#1E293B] dark:bg-[#0B1120]">
            <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#CBD5E1]">
              Operational Scope Disclaimer
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              RunwayPulse is a <strong>decision-support and situational-awareness prototype</strong>. It is not certified for primary air traffic control (ATC) separation, surface movement guidance, or safety-critical runway clearance decisions. Speed and distance estimates from uncalibrated video pixels are labeled accordingly.
            </p>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:flex-row sm:items-center sm:justify-between dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Reset Demo Data
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                Restores seeded Flight Archive, FOD &amp; Wildlife alerts, and turnaround milestones.
              </p>
            </div>
            <button
              type="button"
              onClick={onResetSimulation}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-[12px] font-medium text-[#0F172A] hover:bg-slate-100 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reset Console Data
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
