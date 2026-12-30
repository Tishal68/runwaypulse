import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  HelpCircle,
  Maximize2,
  Minimize2,
  Move,
  Pause,
  Play,
  RotateCcw,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { RUNWAY_GEOMETRIES } from '../../data/seedData';
import {
  buildStreamUrl,
  checkStreamAvailable,
  detectImageWithBackend,
  mapBackendClassToObjectClass,
  postTelemetryIngest,
} from '../../services/backendClient';
import type { DetectorEngineStatus, VideoDetectorService } from '../../services/videoDetector';
import type {
  ActiveTrack,
  CalibrationPoint,
  ConnectionState,
  DetectorSettings,
  FlightRecord,
  HazardAlert,
  LiveEvent,
  OperatingMode,
  OverlayConfig,
  RiskAssessment,
  RunwayCalibration,
  RunwayId,
  VideoSourceMeta,
  VideoTimelineMarker,
} from '../../types/aviation';
import {
  createEmptyTrackerState,
  matchDetectionsToTracks,
  type PolygonPoint,
  type RawDetection,
  type TrackerState,
} from '../../utils/cvTracker';
import { formatUtcTime } from '../../utils/simulation';
import { EMPTY_RISK } from '../../utils/runwayStore';
import { safeParseJson, validateRunwayCalibration } from '../../utils/validators';

interface RunwayViewportProps {
  runway: RunwayId;
  tracks: ActiveTrack[];
  overlays: OverlayConfig;
  operatingMode: OperatingMode;
  backendUrl: string;
  connectionState: ConnectionState;
  detectorSettings: DetectorSettings;
  onSwitchToSimulation: () => void;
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
  selectedTrackId?: string | null;
  onSelectTrack?: (trackId: string | null) => void;
}

const VIEW_W = 1000;
const VIEW_H = 562.5;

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

function loadCalibration(runway: RunwayId): RunwayCalibration {
  try {
    const raw = localStorage.getItem(`runwaypulse.cal.${runway}`);
    const validated = validateRunwayCalibration(safeParseJson(raw));
    if (validated) return validated;
  } catch {
    // Fallback to default geometry
  }
  return parseDefaultCalibration(runway);
}

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function RunwayViewport({
  runway,
  tracks,
  overlays,
  operatingMode,
  backendUrl,
  connectionState,
  detectorSettings,
  onSwitchToSimulation,
  onDetectionUpdate,
  onVideoStatusChange,
  onSnapshotCaptured,
  onAutoIncursionAlert,
  selectedTrackId = null,
  onSelectTrack,
}: RunwayViewportProps) {
  const geom = RUNWAY_GEOMETRIES[runway];

  const [calibration, setCalibration] = useState<RunwayCalibration>(() =>
    loadCalibration(runway)
  );
  const [editingRoi, setEditingRoi] = useState(false);
  const [dragTarget, setDragTarget] = useState<
    | { type: 'roi'; index: number }
    | { type: 'tdzTop' }
    | { type: 'tdzBottom' }
    | null
  >(null);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [videosByRunway, setVideosByRunway] = useState<
    Record<RunwayId, { url: string; name: string } | null>
  >({
    'RWY 27L': null,
    'RWY 09R': null,
  });
  const localVideoUrl = videosByRunway[runway]?.url ?? null;
  const localVideoName = videosByRunway[runway]?.name ?? '';
  const videosRef = useRef(videosByRunway);
  videosRef.current = videosByRunway;
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [mjpegError, setMjpegError] = useState(false);
  const [streamAvailable, setStreamAvailable] = useState(false);
  const [streamCheckDetail, setStreamCheckDetail] = useState<string | null>(null);
  const [backendSahi, setBackendSahi] = useState(false);
  const [backendInferError, setBackendInferError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const viewportContainerRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [engineStatus, setEngineStatus] = useState<DetectorEngineStatus>('initializing');
  const [snapshotFlash, setSnapshotFlash] = useState(false);
  const [markers, setMarkers] = useState<VideoTimelineMarker[]>([]);
  const [riskLevel, setRiskLevel] = useState<RiskAssessment['level']>('CLEAR');

  const videoRef = useRef<HTMLVideoElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const detectorRef = useRef<VideoDetectorService | null>(null);
  const trackerRef = useRef<TrackerState>(createEmptyTrackerState());
  const lastDetectAtRef = useRef<number>(0);
  const isDetectingRef = useRef<boolean>(false);
  const lastVideoTimeRef = useRef<number>(0);
  const lastAutoCaptureAtRef = useRef<number>(0);
  const fpsWindowRef = useRef<number[]>([]);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backendSahiRef = useRef<boolean>(backendSahi);
  backendSahiRef.current = backendSahi;
  const backendUrlRef = useRef<string>(backendUrl);
  backendUrlRef.current = backendUrl;
  const operatingModeRef = useRef<OperatingMode>(operatingMode);
  operatingModeRef.current = operatingMode;
  const runTokenRef = useRef<number>(0);
  const activeRunwayRef = useRef<RunwayId>(runway);
  activeRunwayRef.current = runway;

  const onDetectionUpdateRef = useRef(onDetectionUpdate);
  onDetectionUpdateRef.current = onDetectionUpdate;
  const onVideoStatusRef = useRef(onVideoStatusChange);
  onVideoStatusRef.current = onVideoStatusChange;
  const settingsRef = useRef(detectorSettings);
  settingsRef.current = detectorSettings;
  const onSnapshotRef = useRef(onSnapshotCaptured);
  onSnapshotRef.current = onSnapshotCaptured;
  const onAutoAlertRef = useRef(onAutoIncursionAlert);
  onAutoAlertRef.current = onAutoIncursionAlert;

  // Reset transient playback UI metadata on runway switch (each runway keeps its own video URL)
  useEffect(() => {
    setCalibration(loadCalibration(runway));
    setEditingRoi(false);
    setMarkers([]);
    setVideoSize(null);
    setVideoError(null);
    setVideoBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(Boolean(videosRef.current[runway]));
  }, [runway]);

  // Persist calibration edits
  useEffect(() => {
    try {
      localStorage.setItem(`runwaypulse.cal.${runway}`, JSON.stringify(calibration));
    } catch {
      // Ignore storage issues
    }
  }, [runway, calibration]);

  // Reload calibration if updated/reset from Settings -> Runway Configuration
  useEffect(() => {
    const onCalUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ runway?: RunwayId }>).detail;
      if (!detail?.runway || detail.runway === runway) {
        setCalibration(loadCalibration(runway));
      }
    };
    window.addEventListener('runwaypulse:calibration-updated', onCalUpdated);
    return () => window.removeEventListener('runwaypulse:calibration-updated', onCalUpdated);
  }, [runway]);

  const roiPercentPoints = useMemo<PolygonPoint[]>(
    () =>
      calibration.roiPoints.map((p) => ({
        x: (p.x / VIEW_W) * 100,
        y: (p.y / VIEW_H) * 100,
      })),
    [calibration.roiPoints]
  );

  const roiPolygonString = useMemo(
    () => calibration.roiPoints.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '),
    [calibration.roiPoints]
  );

  const tripwireXPercent = useMemo(
    () => ((calibration.tdzTop.x + calibration.tdzBottom.x) / 2 / VIEW_W) * 100,
    [calibration.tdzTop.x, calibration.tdzBottom.x]
  );

  const tripwireLinePct = useMemo(
    () => ({
      x1: (calibration.tdzTop.x / VIEW_W) * 100,
      y1: (calibration.tdzTop.y / VIEW_H) * 100,
      x2: (calibration.tdzBottom.x / VIEW_W) * 100,
      y2: (calibration.tdzBottom.y / VIEW_H) * 100,
    }),
    [calibration.tdzTop, calibration.tdzBottom]
  );

  const activeVideoSrc = localVideoUrl;
  const streamUrl = useMemo(() => buildStreamUrl(backendUrl), [backendUrl]);
  const showMjpeg =
    operatingMode === 'backend' &&
    !localVideoUrl &&
    streamAvailable &&
    !mjpegError &&
    Boolean(streamUrl);

  const probeBackendStream = useCallback(async (forceDirectProbe = false) => {
    if (operatingMode !== 'backend' || localVideoUrl || !streamUrl) {
      setStreamAvailable(false);
      setStreamCheckDetail(null);
      return;
    }
    const res = await checkStreamAvailable(backendUrl, runway, forceDirectProbe);
    setStreamAvailable(res.available);
    setStreamCheckDetail(res.available ? null : res.detail ?? null);
    if (res.available) setMjpegError(false);
  }, [operatingMode, localVideoUrl, streamUrl, backendUrl, runway]);

  useEffect(() => {
    void probeBackendStream();
  }, [probeBackendStream]);

  // Revoke all per-runway object URLs and dispose TF.js VRAM on unmount
  useEffect(() => {
    return () => {
      Object.values(videosRef.current).forEach((entry) => {
        if (entry?.url) URL.revokeObjectURL(entry.url);
      });
      detectorRef.current?.dispose();
    };
  }, []);

  // Report live video playback/buffering status to TopBar state machine
  useEffect(() => {
    onVideoStatusRef.current({
      runway,
      videoSource: activeVideoSrc
        ? {
            name: localVideoName || 'Local video',
            width: videoSize?.w ?? 0,
            height: videoSize?.h ?? 0,
            durationSec: duration,
          }
        : null,
      videoPaused: Boolean(activeVideoSrc) && !isPlaying,
      videoBuffering: Boolean(activeVideoSrc) && videoBuffering,
    });
  }, [runway, activeVideoSrc, localVideoName, videoSize, duration, isPlaying, videoBuffering]);

  // LAZY-LOAD TensorFlow.js & COCO-SSD ONLY in browser mode; in backend mode use FastAPI YOLO11m ONNX
  useEffect(() => {
    if (!activeVideoSrc) return;
    if (operatingMode === 'backend') {
      setEngineStatus('backend_onnx');
      setBackendInferError(null);
      return;
    }
    let active = true;
    setEngineStatus('initializing');

    (async () => {
      if (!detectorRef.current) {
        const mod = await import('../../services/videoDetector');
        if (!active) return;
        detectorRef.current = new mod.VideoDetectorService();
      }
      const status = await detectorRef.current.init(detectorSettings.modelBase);
      if (active) setEngineStatus(status);
    })().catch(() => {
      if (active) setEngineStatus('motion_fallback');
    });

    return () => {
      active = false;
    };
  }, [activeVideoSrc, detectorSettings.modelBase, operatingMode]);

  const captureVideoFrameDataUrl = useCallback((): string | undefined => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return undefined;
    const canvas = document.createElement('canvas');
    const w = 640;
    const h = Math.round((video.videoHeight / video.videoWidth) * w) || 360;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.82);
  }, []);

  const captureVideoFrameBlob = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return null;
    }
    const maxW = backendSahiRef.current ? 1280 : 960;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.max(32, Math.round(video.videoWidth * scale));
    const h = Math.max(32, Math.round(video.videoHeight * scale));
    const canvas = frameCanvasRef.current ?? document.createElement('canvas');
    frameCanvasRef.current = canvas;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85)
    );
  }, []);

  const resetTrackerOnly = useCallback(() => {
    runTokenRef.current += 1;
    trackerRef.current = createEmptyTrackerState();
    detectorRef.current?.resetMotionModel();
    lastVideoTimeRef.current = 0;
    isDetectingRef.current = false;
    setRiskLevel('CLEAR');
    setBackendInferError(null);
  }, []);

  // Reset tracker & bump runToken on video or runway change (preserves persisted event history in App)
  useEffect(() => {
    resetTrackerOnly();
    setMarkers([]);
  }, [activeVideoSrc, runway, operatingMode, resetTrackerOnly]);

  // Continuous REAL frame-by-frame detection (Local TF.js COCO-SSD OR FastAPI YOLO11m ONNX)
  useEffect(() => {
    if (showMjpeg || !activeVideoSrc) return;
    let stopped = false;
    const effectRunway = runway;
    const effectToken = runTokenRef.current;

    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      const isBackendMode = operatingModeRef.current === 'backend';
      const detector = detectorRef.current;

      if (
        video &&
        (isBackendMode || detector) &&
        !video.paused &&
        !video.ended &&
        !isDetectingRef.current &&
        video.readyState >= 2 &&
        video.videoWidth > 0
      ) {
        const now = performance.now();
        const minIntervalMs = isBackendMode ? 180 : 100;
        if (now - lastDetectAtRef.current >= minIntervalMs) {
          isDetectingRef.current = true;
          const prevVideoT = lastVideoTimeRef.current;
          const curVideoT = video.currentTime;

          if (curVideoT + 0.5 < prevVideoT) {
            trackerRef.current = createEmptyTrackerState();
            detector?.resetMotionModel();
            setMarkers([]);
          }

          const dtSec =
            curVideoT > prevVideoT
              ? Math.min(curVideoT - prevVideoT, 1.5)
              : Math.max(0.1, (now - lastDetectAtRef.current) / 1000);
          lastVideoTimeRef.current = curVideoT;
          lastDetectAtRef.current = now;

          try {
            const curSettings = settingsRef.current;
            let rawDetections: RawDetection[] = [];
            let inferenceMs = 0;
            let nextEngine: DetectorEngineStatus = 'backend_onnx';

            if (isBackendMode) {
              const frameBlob = await captureVideoFrameBlob();
              if (!frameBlob) return;
              const apiRes = await detectImageWithBackend(backendUrlRef.current, frameBlob, {
                conf: curSettings.confidenceThreshold,
                iou: curSettings.nmsIouThreshold,
                sahi: backendSahiRef.current,
                maxFodAreaPct: 25,
              });
              if (!apiRes.ok) {
                if (!stopped && effectRunway === activeRunwayRef.current) {
                  setBackendInferError(apiRes.error);
                }
                return;
              }
              if (!stopped) setBackendInferError(null);
              inferenceMs = apiRes.data.latencyMs;
              nextEngine = 'backend_onnx';
              rawDetections = apiRes.data.detections.map((d) => ({
                label: d.className,
                objectClass: mapBackendClassToObjectClass(d.className),
                confidence: d.confidence,
                box: d.bboxPct,
              }));
            } else if (detector) {
              const result = await detector.detect(video, curSettings);
              rawDetections = result.detections;
              inferenceMs = result.inferenceMs;
              nextEngine = result.engine;
            }

            // Guard against stale async inference results after runway/video switch
            if (
              !stopped &&
              effectRunway === activeRunwayRef.current &&
              effectToken === runTokenRef.current
            ) {
              setEngineStatus(nextEngine);
              const matched = matchDetectionsToTracks(
                trackerRef.current,
                rawDetections,
                dtSec,
                effectRunway,
                roiPercentPoints,
                tripwireXPercent,
                formatUtcTime(new Date()),
                geom.headingDeg,
                {
                  nmsIouThreshold: curSettings.nmsIouThreshold,
                  incursionConfirmFrames: curSettings.incursionConfirmFrames,
                },
                tripwireLinePct
              );
              trackerRef.current = matched.tracker;
              setRiskLevel(matched.risk.level);

              // Record seek-bar timeline markers for notable events
              const newMarkers: VideoTimelineMarker[] = [];
              for (const ev of matched.events) {
                if (
                  ev.severity === 'critical' ||
                  ev.severity === 'warning' ||
                  ev.message.includes('crossed')
                ) {
                  newMarkers.push({
                    id: ev.id,
                    videoTimeSec: curVideoT,
                    label: ev.message,
                    severity:
                      ev.severity === 'critical'
                        ? 'critical'
                        : ev.severity === 'warning'
                        ? 'caution'
                        : 'info',
                  });
                }
              }
              if (newMarkers.length > 0) {
                setMarkers((prev) => [...prev, ...newMarkers].slice(-24));
              }

              const frameSource = isBackendMode ? ('backend' as const) : ('local_cv' as const);

              // Automated evidence capture on confirmed INCURSION transition (10s cooldown)
              if (
                matched.newIncursionTriggered &&
                curSettings.autoCaptureIncursions &&
                now - lastAutoCaptureAtRef.current > 10000
              ) {
                lastAutoCaptureAtRef.current = now;
                const dataUrl = captureVideoFrameDataUrl();
                const nowUtc = formatUtcTime(new Date());
                const primary =
                  matched.activeTracks.find((t) => t.incursionAlert) ??
                  matched.activeTracks[0];

                onSnapshotRef.current({
                  id: `inc-snap-${Date.now()}`,
                  timestampUtc: nowUtc,
                  trackId: primary?.id ?? 'ROI',
                  callsign: localVideoName || 'AUTO-EVIDENCE',
                  aircraftType: matched.risk.conflictTrackIds.join(' + ') || 'Conflict',
                  runway: effectRunway,
                  operation: 'Incursion',
                  touchdownQuality: 'N/A',
                  rotSec: primary?.rotSec ?? 0,
                  status: 'Alert',
                  maxSpeedKt: primary?.speedKt ?? 0,
                  tdzOffsetM: 0,
                  exitTaxiway: formatVideoTime(curVideoT),
                  confidence: primary?.confidence ?? 0.9,
                  snapshotVariant: 'day',
                  snapshotDataUrl: dataUrl,
                  source: frameSource,
                  calibrated: false,
                  bboxSnapshot: primary
                    ? { x: primary.x, y: primary.y, w: primary.w, h: primary.h }
                    : { x: 20, y: 40, w: 60, h: 35 },
                  timeline: [
                    {
                      timeUtc: nowUtc,
                      label: 'Confirmed incursion auto-captured',
                      detail: matched.risk.reason,
                      severity: 'critical',
                    },
                  ],
                });

                onAutoAlertRef.current({
                  id: `hz-auto-${Date.now()}`,
                  timestampUtc: nowUtc,
                  category: 'Incursion',
                  title: `Confirmed runway conflict on ${effectRunway}`,
                  description: matched.risk.reason,
                  severity: 'Critical',
                  status: 'Open',
                  sector: `${effectRunway} · Active ROI`,
                  coordinates: `Video ${formatVideoTime(curVideoT)}`,
                  confidence: primary?.confidence ?? 0.9,
                  imageUrl: dataUrl,
                  updatedAtUtc: nowUtc,
                  source: frameSource,
                  dedupeKey: `Incursion:${effectRunway} · Active ROI`,
                  lastTriggeredMs: Date.now(),
                  auditTrail: [
                    {
                      timestampUtc: nowUtc,
                      action: 'Alert created',
                      note: `Auto-captured from ${isBackendMode ? 'FastAPI ONNX' : 'local'} video (${formatVideoTime(curVideoT)})`,
                    },
                  ],
                });
              }

              const tEnd = performance.now();
              fpsWindowRef.current.push(tEnd);
              fpsWindowRef.current = fpsWindowRef.current.filter((t) => tEnd - t <= 2000);
              const measuredFps = Number(
                Math.min(30, fpsWindowRef.current.length / 2).toFixed(1)
              );

              const taggedCompletions = matched.completions.map((c) => ({
                ...c,
                source: frameSource,
                calibrated: false,
              }));

              const activeTracksForStore = matched.activeTracks.map((t) => ({
                ...t,
                calibrated: false,
              }));

              if (isBackendMode) {
                void postTelemetryIngest(backendUrlRef.current, {
                  runway: effectRunway,
                  latencyMs: inferenceMs,
                  fps: measuredFps,
                  activeTracks: activeTracksForStore,
                  lastRotSec: matched.completions[0]?.rotSec ?? null,
                  risk: matched.risk,
                  event: matched.events[0] ?? null,
                  cameraOk: true,
                });
              }

              onDetectionUpdateRef.current({
                runway: effectRunway,
                tracks: activeTracksForStore,
                inferenceMs,
                fps: measuredFps,
                events: matched.events,
                completions: taggedCompletions,
                engine: nextEngine,
                risk: matched.risk,
                heartbeatMs: Date.now(),
              });
            }
          } finally {
            isDetectingRef.current = false;
          }
        }
      }
    };

    const timer = window.setInterval(tick, 110);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [
    showMjpeg,
    activeVideoSrc,
    runway,
    operatingMode,
    roiPercentPoints,
    tripwireXPercent,
    tripwireLinePct,
    geom.headingDeg,
    captureVideoFrameDataUrl,
    captureVideoFrameBlob,
    localVideoName,
  ]);

  // Interactive ROI vertex dragging handlers
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragTarget || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(VIEW_W, ((e.clientX - rect.left) / rect.width) * VIEW_W));
    const y = Math.max(0, Math.min(VIEW_H, ((e.clientY - rect.top) / rect.height) * VIEW_H));

    setCalibration((prev) => {
      if (dragTarget.type === 'roi') {
        const nextPts = prev.roiPoints.map((pt, i) =>
          i === dragTarget.index ? { x, y } : pt
        );
        return { ...prev, roiPoints: nextPts };
      }
      if (dragTarget.type === 'tdzTop') return { ...prev, tdzTop: { x, y } };
      return { ...prev, tdzBottom: { x, y } };
    });
  };

  const handlePointerUp = () => setDragTarget(null);

  const loadVideoFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      const isVideoMime = file.type.startsWith('video/');
      const isVideoExt = /\.(mp4|webm|mov|m4v|ogv|ogg|mkv|avi)$/i.test(file.name);
      if (!isVideoMime && !isVideoExt) return;
      const prevEntry = videosRef.current[runway];
      if (prevEntry?.url) URL.revokeObjectURL(prevEntry.url);
      const url = URL.createObjectURL(file);
      setVideosByRunway((prev) => ({
        ...prev,
        [runway]: { url, name: file.name },
      }));
      setVideoSize(null);
      setVideoError(null);
      setMjpegError(false);
      setEditingRoi(false);
      setIsPlaying(true);
      setCurrentTime(0);
      setDuration(0);
      setMarkers([]);
    },
    [runway]
  );

  const clearLocalVideo = () => {
    const prevEntry = videosRef.current[runway];
    if (prevEntry?.url) URL.revokeObjectURL(prevEntry.url);
    setVideosByRunway((prev) => ({
      ...prev,
      [runway]: null,
    }));
    setVideoSize(null);
    setVideoError(null);
    setVideoBuffering(false);
    setEditingRoi(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setMarkers([]);
    resetTrackerOnly();
    onSelectTrack?.(null);
    onDetectionUpdateRef.current({
      runway,
      tracks: [],
      inferenceMs: 0,
      fps: 0,
      events: [],
      completions: [],
      engine: operatingMode === 'backend' ? 'backend_onnx' : 'initializing',
      risk: EMPTY_RISK,
    });
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    if (video.paused) {
      video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(duration) || duration <= 0) return;
    video.currentTime = value;
    setCurrentTime(value);
    trackerRef.current = createEmptyTrackerState();
    detectorRef.current?.resetMotionModel();
    lastVideoTimeRef.current = value;
  };

  const cycleSpeed = () => {
    const next = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : playbackRate === 2 ? 0.5 : 1;
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const captureManualSnapshot = () => {
    const dataUrl = captureVideoFrameDataUrl();
    if (!dataUrl) return;
    const primary = tracks.find((t) => t.objectClass === 'aircraft') ?? tracks[0];
    const nowUtc = formatUtcTime(new Date());

    onSnapshotCaptured({
      id: `snap-${Date.now()}`,
      timestampUtc: nowUtc,
      trackId: primary?.id ?? 'FRAME',
      callsign: localVideoName || 'RUNWAY-CAM',
      aircraftType: primary
        ? `${primary.callsign} (${Math.round(primary.confidence * 100)}%)`
        : 'Manual Capture',
      runway,
      operation:
        riskLevel === 'INCURSION'
          ? 'Incursion'
          : primary?.operation === 'Takeoff'
          ? 'Takeoff'
          : 'Landing',
      touchdownQuality: 'N/A',
      rotSec: primary?.rotSec ?? 0,
      status: riskLevel === 'INCURSION' ? 'Alert' : 'Cleared',
      maxSpeedKt: primary?.speedKt ?? 0,
      tdzOffsetM: 0,
      exitTaxiway: formatVideoTime(currentTime),
      confidence: primary?.confidence ?? 1,
      snapshotVariant: 'day',
      snapshotDataUrl: dataUrl,
      source: operatingMode === 'backend' ? 'backend' : 'local_cv',
      calibrated: false,
      bboxSnapshot: primary
        ? { x: primary.x, y: primary.y, w: primary.w, h: primary.h }
        : { x: 25, y: 35, w: 50, h: 35 },
      timeline: [
        {
          timeUtc: nowUtc,
          label: 'Manual video snapshot',
          detail: `Captured at ${formatVideoTime(currentTime)} (${tracks.length} active tracks, risk: ${riskLevel}).`,
          severity: riskLevel === 'INCURSION' ? 'critical' : 'normal',
        },
      ],
    });

    setSnapshotFlash(true);
    window.setTimeout(() => setSnapshotFlash(false), 320);
  };

  const engineLabel =
    showMjpeg && connectionState === 'connected'
      ? 'YOLO11m LIVE'
      : engineStatus === 'backend_onnx'
      ? 'YOLO11m ONNX'
      : engineStatus === 'coco_ssd_ready'
      ? 'COCO-SSD CV'
      : engineStatus === 'motion_fallback'
      ? 'MOTION CV'
      : 'LOADING CV...';

  // Fullscreen & keyboard shortcuts (Space, Left/Right, S, R, ?) when monitoring a video
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === viewportContainerRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = viewportContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  const visibleTracks = tracks.filter((t) => t.objectClass !== 'motion');
  const pinnedTrack = selectedTrackId
    ? visibleTracks.find((t) => t.id === selectedTrackId) ?? null
    : null;

  return (
    <div className="space-y-2.5">
      <div
        ref={viewportContainerRef}
        tabIndex={0}
        onKeyDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target &&
            (target.tagName === 'INPUT' ||
              target.tagName === 'TEXTAREA' ||
              target.tagName === 'SELECT')
          ) {
            return;
          }
          if (!activeVideoSrc) return;
          if (e.key === ' ') {
            e.preventDefault();
            togglePlay();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            handleSeek(Math.max(0, currentTime - 2));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            handleSeek(Math.min(duration || currentTime + 2, currentTime + 2));
          } else if (e.key === 's' || e.key === 'S') {
            e.preventDefault();
            captureManualSnapshot();
          } else if (e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            setEditingRoi((v) => !v);
          } else if (e.key === '?') {
            e.preventDefault();
            setShowShortcuts((v) => !v);
          }
        }}
        data-testid="runway-viewport"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          loadVideoFile(e.dataTransfer.files?.[0]);
        }}
        className={`relative w-full overflow-hidden rounded-lg border ${
          activeVideoSrc || showMjpeg
            ? 'aspect-[16/9] bg-[#0F172A]'
            : 'min-h-[290px] sm:aspect-[16/9] bg-[#F8FAFC] dark:bg-[#0F172A]'
        } ${
          riskLevel === 'INCURSION'
            ? 'border-[#DC4444]'
            : riskLevel === 'CAUTION'
            ? 'border-[#F59E0B]'
            : 'border-[#E2E8F0] dark:border-[#1E293B]'
        }`}
      >
        {showMjpeg ? (
          <img
            src={streamUrl}
            alt={`Live MJPEG stream from ${streamUrl}`}
            referrerPolicy="no-referrer"
            onError={() => setMjpegError(true)}
            className="h-full w-full object-contain"
          />
        ) : activeVideoSrc ? (
          <div className="flex h-full w-full items-center justify-center bg-[#020617]">
            <div
              className="relative max-h-full max-w-full"
              style={
                videoSize
                  ? videoSize.w / videoSize.h >= 16 / 9
                    ? { aspectRatio: `${videoSize.w} / ${videoSize.h}`, width: '100%', height: 'auto' }
                    : { aspectRatio: `${videoSize.w} / ${videoSize.h}`, height: '100%', width: 'auto' }
                  : { width: '100%', height: '100%' }
              }
            >
              <video
                ref={videoRef}
                key={activeVideoSrc}
                src={activeVideoSrc}
                autoPlay
                loop
                muted
                playsInline
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setDuration(v.duration || 0);
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setVideoSize({ w: v.videoWidth, h: v.videoHeight });
                  }
                  setVideoError(null);
                  setVideoBuffering(false);
                  v.playbackRate = playbackRate;
                }}
                onCanPlay={() => setVideoBuffering(false)}
                onWaiting={() => setVideoBuffering(true)}
                onStalled={() => setVideoBuffering(true)}
                onPlaying={() => {
                  setIsPlaying(true);
                  setVideoBuffering(false);
                }}
                onError={() => {
                  setVideoBuffering(false);
                  setVideoError(
                    'This video format or codec could not be decoded by your browser. Try an H.264 MP4 or WebM file.'
                  );
                  setIsPlaying(false);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                className="h-full w-full object-fill bg-slate-950"
              />

              {videoBuffering && !videoError && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/55">
                  <span className="rounded-md border border-slate-700 bg-slate-950/90 px-3 py-1.5 font-mono text-[11px] font-medium text-slate-200">
                    Buffering video frame...
                  </span>
                </div>
              )}

              {videoError && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-5 text-center">
                  <div className="max-w-sm rounded-lg border border-slate-700 bg-[#0F172A] p-4 text-white">
                    <p className="text-sm font-semibold">Unable to play video</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{videoError}</p>
                    <div className="mt-3 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Choose Another Video
                      </button>
                      <button
                        type="button"
                        onClick={clearLocalVideo}
                        className="rounded-md border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Vector HUD & Interactive Calibration Layer (locked 1:1 to video frame) */}
              {!videoError && (
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
                  preserveAspectRatio="none"
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className={`absolute inset-0 h-full w-full ${
                    editingRoi ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
                  }`}
                >
            {(overlays.showRoi || editingRoi) && (
              <g>
                <polygon
                  points={roiPolygonString}
                  fill={
                    riskLevel === 'INCURSION'
                      ? 'rgba(220,38,38,0.16)'
                      : riskLevel === 'CAUTION'
                      ? 'rgba(217,119,6,0.1)'
                      : 'rgba(37,99,235,0.06)'
                  }
                  stroke={
                    riskLevel === 'INCURSION'
                      ? '#EF4444'
                      : riskLevel === 'CAUTION'
                      ? '#F59E0B'
                      : '#3B82F6'
                  }
                  strokeWidth="2"
                  strokeDasharray="10 6"
                />
                {editingRoi &&
                  calibration.roiPoints.map((pt, idx) => (
                    <circle
                      key={`roi-pt-${idx}`}
                      cx={Math.max(12, Math.min(VIEW_W - 12, pt.x))}
                      cy={Math.max(12, Math.min(VIEW_H - 12, pt.y))}
                      r="9"
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth="2.5"
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragTarget({ type: 'roi', index: idx });
                      }}
                    />
                  ))}
              </g>
            )}

            {(overlays.showTdz || editingRoi) && (
              <g>
                <line
                  x1={calibration.tdzTop.x}
                  y1={calibration.tdzTop.y}
                  x2={calibration.tdzBottom.x}
                  y2={calibration.tdzBottom.y}
                  stroke="#F59E0B"
                  strokeWidth="2.5"
                />
                <circle
                  cx={calibration.tdzTop.x}
                  cy={calibration.tdzTop.y}
                  r={editingRoi ? 8 : 4}
                  fill="#F59E0B"
                  stroke={editingRoi ? '#FFFFFF' : 'none'}
                  strokeWidth="2"
                  className={editingRoi ? 'cursor-grab' : ''}
                  onPointerDown={
                    editingRoi
                      ? (e) => {
                          e.stopPropagation();
                          setDragTarget({ type: 'tdzTop' });
                        }
                      : undefined
                  }
                />
                <circle
                  cx={calibration.tdzBottom.x}
                  cy={calibration.tdzBottom.y}
                  r={editingRoi ? 8 : 4}
                  fill="#F59E0B"
                  stroke={editingRoi ? '#FFFFFF' : 'none'}
                  strokeWidth="2"
                  className={editingRoi ? 'cursor-grab' : ''}
                  onPointerDown={
                    editingRoi
                      ? (e) => {
                          e.stopPropagation();
                          setDragTarget({ type: 'tdzBottom' });
                        }
                      : undefined
                  }
                />
                <rect
                  x={calibration.tdzTop.x - 54}
                  y={calibration.tdzTop.y - 24}
                  width="108"
                  height="19"
                  rx="3"
                  fill="rgba(15,23,42,0.88)"
                  stroke="#F59E0B"
                  strokeWidth="1"
                />
                <text
                  x={calibration.tdzTop.x}
                  y={calibration.tdzTop.y - 11.5}
                  textAnchor="middle"
                  fill="#FCD34D"
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                >
                  DEP / TDZ LINE
                </text>
              </g>
            )}

            {overlays.showVectors &&
              visibleTracks.map((track) => {
                const vx = track.vx ?? 0;
                const vy = track.vy ?? 0;
                if (Math.hypot(vx, vy) < 0.35) return null;
                const cx = ((track.x + track.w / 2) / 100) * VIEW_W;
                const cy = ((track.y + track.h / 2) / 100) * VIEW_H;
                const dx = Math.max(-90, Math.min(90, vx * 14));
                const dy = Math.max(-70, Math.min(70, vy * 8));
                const stroke = track.incursionAlert
                  ? '#EF4444'
                  : track.riskLevel === 'CAUTION'
                  ? '#F59E0B'
                  : '#38BDF8';
                return (
                  <g key={`vec-${track.id}`}>
                    <line
                      x1={cx}
                      y1={cy}
                      x2={cx + dx}
                      y2={cy + dy}
                      stroke={stroke}
                      strokeWidth="2.2"
                    />
                    <circle cx={cx + dx} cy={cy + dy} r="3.5" fill={stroke} />
                  </g>
                );
              })}
                </svg>
              )}

              {/* Bounding Boxes for real tracked objects (locked 1:1 to video frame) */}
              {overlays.showTracks && !videoError && (
                <div className="pointer-events-none absolute inset-0">
                  {visibleTracks.map((track) => {
                    const isIncursion = track.riskLevel === 'INCURSION';
                    const isCaution = track.riskLevel === 'CAUTION';
                    const isWildlife = track.objectClass === 'wildlife';
                    const isVehicle = track.objectClass === 'vehicle';

                    const borderClass = isIncursion
                      ? 'border-[#DC2626]'
                      : isCaution || isWildlife || isVehicle
                      ? 'border-[#D97706]'
                      : track.inRoi
                      ? 'border-[#2563EB]'
                      : 'border-[#059669]';
                    const tagBgClass = isIncursion
                      ? 'bg-[#DC2626] text-white'
                      : isCaution || isWildlife || isVehicle
                      ? 'bg-[#D97706] text-white'
                      : track.inRoi
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#059669] text-white';

                    const isSelected = selectedTrackId === track.id;
                    return (
                      <div
                        key={`bbox-${track.id}`}
                        role="button"
                        tabIndex={editingRoi ? -1 : 0}
                        aria-label={`Inspect track ${track.id}`}
                        onClick={() => {
                          if (!editingRoi) onSelectTrack?.(isSelected ? null : track.id);
                        }}
                        onKeyDown={(e) => {
                          if (!editingRoi && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            onSelectTrack?.(isSelected ? null : track.id);
                          }
                        }}
                        style={{
                          left: `${track.x}%`,
                          top: `${track.y}%`,
                          width: `${track.w}%`,
                          height: `${track.h}%`,
                        }}
                        className={`pointer-events-auto cursor-pointer absolute border-[2px] transition-all duration-150 ${borderClass} ${
                          isSelected ? 'ring-2 ring-white/90 shadow-lg' : ''
                        }`}
                      >
                        <div
                          className={`absolute -top-5 sm:-top-6 left-0 flex items-center gap-1 sm:gap-1.5 rounded-t px-1.5 py-0.5 font-mono text-[9px] sm:text-[10px] font-medium tabular-nums whitespace-nowrap shadow-xs ${tagBgClass}`}
                        >
                          <span>{track.id}</span>
                          <span className="hidden sm:inline opacity-85">
                            {track.callsign !== track.id ? track.callsign : track.aircraftType}
                          </span>
                          <span className="opacity-90">{Math.round(track.confidence * 100)}%</span>
                          {track.inRoi && !track.isAirborne && track.rotSec > 0 && (
                            <span className="hidden sm:inline border-l border-white/30 pl-1.5">
                              ROT {track.rotSec.toFixed(1)}s
                            </span>
                          )}
                        </div>

                        <div className="hidden sm:block absolute -bottom-5 left-0 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] text-slate-100 tabular-nums whitespace-nowrap">
                          {track.isAirborne ? 'Airborne Climb' : track.phase}
                          {track.speedKt > 0
                            ? track.calibrated === false
                              ? ` · ~${track.speedKt} est. (uncal)`
                              : ` · ${track.speedKt} kt`
                            : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-[290px] w-full items-center justify-center p-4 sm:p-6">
            <div className="flex w-full max-w-md flex-col items-center rounded-md border border-dashed border-[#CBD5E1] bg-[#FFFFFF] px-5 py-6 text-center dark:border-[#334155] dark:bg-[#0B111E]">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#EFF6FF] text-[#2563EB] dark:border-[#334155] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]">
                <Upload className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-[14px] font-semibold text-[#172033] dark:text-[#F8FAFC]">
                {operatingMode === 'backend'
                  ? `FastAPI + YOLO11m Ready (${runway})`
                  : `Upload Runway Video (${runway})`}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                {operatingMode === 'backend'
                  ? 'Select or drop runway footage to run YOLOv11m ONNX detection via FastAPI, or connect an RTSP camera stream.'
                  : 'Select or drop runway footage for real-time object detection, tracking IDs, ROT timing, and ROI monitoring.'}
              </p>
              <div className="mt-2 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                Supported: MP4 · WebM · MOV · M4V · MKV · AVI
              </div>
              {operatingMode === 'backend' && streamCheckDetail && (
                <p className="mt-2 rounded border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1 font-mono text-[10px] text-[#64748B] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]">
                  RTSP: {streamCheckDetail}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-4 py-2 text-[12px] font-medium text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {operatingMode === 'backend' ? 'Upload Video' : 'Upload Video'}
                </button>
                {operatingMode === 'backend' && (
                  <button
                    type="button"
                    onClick={() => void probeBackendStream(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-[12px] font-medium text-[#172033] hover:bg-[#F4F6F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry RTSP
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {snapshotFlash && <div className="pointer-events-none absolute inset-0 bg-white/40" />}

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,.mp4,.webm,.mov,.m4v,.ogv,.ogg,.mkv,.avi"
          className="hidden"
          onChange={(e) => {
            loadVideoFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Minimal non-intrusive HUD telemetry badge ONLY when active */}
        {(activeVideoSrc || showMjpeg) && (
          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
            <div className="pointer-events-auto flex items-center gap-1.5 min-w-0 font-mono text-[10px] font-medium text-white tabular-nums">
              <span className="rounded bg-[#17243A]/85 px-2 py-1 whitespace-nowrap shrink-0">
                {runway} · {engineLabel}
              </span>
              {localVideoUrl && (
                <span className="hidden md:inline-flex items-center gap-1.5 rounded bg-[#2563EB]/90 px-2 py-1 text-white min-w-0">
                  <Video className="h-3 w-3 shrink-0" />
                  <span className="max-w-[140px] truncate">{localVideoName}</span>
                  <button
                    type="button"
                    onClick={clearLocalVideo}
                    aria-label="Unload video"
                    className="ml-0.5 hover:opacity-80 cursor-pointer shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {riskLevel === 'INCURSION' && (
                <span className="rounded bg-[#DC4444] px-2 py-1 font-semibold tracking-wide text-white whitespace-nowrap shrink-0">
                  CONFIRMED INCURSION
                </span>
              )}
              {riskLevel === 'CAUTION' && (
                <span className="rounded bg-[#F59E0B] px-2 py-1 font-semibold tracking-wide text-white whitespace-nowrap shrink-0">
                  CAUTION
                </span>
              )}
            </div>
          </div>
        )}

        {/* Keyboard shortcuts overlay */}
        {showShortcuts && activeVideoSrc && (
          <div className="absolute right-3 top-12 z-30 w-56 rounded-md border border-slate-700 bg-slate-950/92 p-3 text-[11px] text-slate-200 shadow-xl backdrop-blur-xs">
            <div className="mb-1.5 flex items-center justify-between font-semibold text-white">
              <span>Viewport Shortcuts</span>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Close shortcuts"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <dl className="space-y-1 font-mono text-[10px] tabular-nums">
              <div className="flex justify-between">
                <dt className="text-slate-400">Play / Pause</dt>
                <dd className="text-white">Space</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Seek ±2s</dt>
                <dd className="text-white">← / →</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Snapshot</dt>
                <dd className="text-white">S</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Edit ROI</dt>
                <dd className="text-white">R</dd>
              </div>
            </dl>
          </div>
        )}

        {/* Pinned Target Inspector Card */}
        {pinnedTrack && !editingRoi && (
          <div className="absolute left-3 bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-md border border-[#3B82F6]/60 bg-slate-950/90 px-3 py-2 font-mono text-[11px] text-slate-100 shadow-lg backdrop-blur-xs tabular-nums">
            <div>
              <div className="flex items-center gap-2 font-semibold text-white">
                <span>{pinnedTrack.id}</span>
                <span className="text-[#93C5FD]">{pinnedTrack.aircraftType}</span>
                <span>{Math.round(pinnedTrack.confidence * 100)}%</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-300">
                {pinnedTrack.phase} · ROT {pinnedTrack.rotSec.toFixed(1)}s · Box ({pinnedTrack.x.toFixed(0)}%, {pinnedTrack.y.toFixed(0)}%)
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectTrack?.(null)}
              aria-label="Unpin target inspector"
              className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* ROI calibration hint banner */}
        {editingRoi && (
          <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-md border border-[#60A5FA]/60 bg-slate-950/88 px-3 py-2 text-[11px] text-slate-100 backdrop-blur-xs">
            <span>Drag blue corner handles to fit Runway ROI or orange dots to reposition the Dep/TDZ line.</span>
            <button
              type="button"
              onClick={() => setCalibration(parseDefaultCalibration(runway))}
              className="rounded border border-slate-600 px-2 py-0.5 font-medium hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              Reset ROI
            </button>
          </div>
        )}

        {operatingMode === 'backend' && backendInferError && activeVideoSrc && !showMjpeg && (
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FDE68A]/70 bg-slate-950/90 px-3 py-2 text-[11px] text-[#FCD34D] backdrop-blur-xs">
            <span>FastAPI inference paused: {backendInferError} ({backendUrl})</span>
            <button
              type="button"
              onClick={onSwitchToSimulation}
              className="rounded border border-slate-600 px-2 py-0.5 font-medium text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              Switch to Local Video CV
            </button>
          </div>
        )}

        {operatingMode === 'backend' && mjpegError && !localVideoUrl && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 p-6 text-center">
            <div className="max-w-md rounded-lg border border-slate-700 bg-[#0F172A] p-5 text-white">
              <h3 className="text-sm font-semibold">Live FastAPI stream unavailable</h3>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                Unable to connect to <span className="font-mono">{streamUrl}</span>. Start your local FastAPI + YOLO11m server or switch back to Video Monitor mode.
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setMjpegError(false)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Stream
                </button>
                <button
                  type="button"
                  onClick={onSwitchToSimulation}
                  className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Use Video Monitor
                </button>
              </div>
            </div>
          </div>
        )}

        {isDraggingFile && (
          <div className="absolute inset-0 flex items-center justify-center border-2 border-dashed border-[#60A5FA] bg-[#0F172A]/85 backdrop-blur-xs">
            <div className="text-center text-white">
              <Upload className="mx-auto h-8 w-8 text-[#60A5FA]" />
              <p className="mt-2 text-sm font-semibold">Drop any video to monitor</p>
              <p className="mt-0.5 text-xs text-slate-300">
                Real-time object detection runs automatically on your video frames
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated Engineering Video Controls Bar directly underneath the viewport */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 dark:border-[#1E293B] dark:bg-[#0F172A]">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F4F6F9] px-2.5 py-1.5 text-[11px] font-medium text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] whitespace-nowrap cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5 text-[#2563EB]" />
          {localVideoUrl ? 'Change Video' : 'Upload Video'}
        </button>

        {!showMjpeg && activeVideoSrc ? (
          <>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F4F6F9] text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F8FAFC] cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>

            <span className="font-mono text-[11px] tabular-nums text-[#172033] dark:text-[#CBD5E1] whitespace-nowrap">
              {formatVideoTime(currentTime)}
            </span>

            <div className="relative flex min-w-[120px] flex-1 items-center">
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.1}
                value={Math.min(currentTime, Math.max(1, duration))}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Seek video timeline"
                className="relative z-10 h-1.5 w-full cursor-pointer accent-[#2563EB]"
              />
              {duration > 0 &&
                markers.map((m) => {
                  const leftPct = Math.max(0, Math.min(100, (m.videoTimeSec / duration) * 100));
                  const color =
                    m.severity === 'critical'
                      ? 'bg-[#DC4444]'
                      : m.severity === 'caution'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#2563EB]';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      title={`${formatVideoTime(m.videoTimeSec)} — ${m.label}`}
                      onClick={() => handleSeek(m.videoTimeSec)}
                      style={{ left: `${leftPct}%` }}
                      aria-label={`Jump to ${m.label}`}
                      className={`absolute -top-2 z-20 h-2.5 w-1.5 -translate-x-1/2 rounded-xs ${color} opacity-90 hover:opacity-100 cursor-pointer`}
                    />
                  );
                })}
            </div>

            <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
              {formatVideoTime(duration)}
            </span>

            <button
              type="button"
              onClick={cycleSpeed}
              title="Cycle playback speed"
              className="rounded border border-[#E2E8F0] bg-[#F4F6F9] px-2 py-1 font-mono text-[11px] font-medium tabular-nums text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] cursor-pointer whitespace-nowrap"
            >
              {playbackRate}x
            </button>

            {operatingMode === 'backend' && (
              <button
                type="button"
                onClick={() => setBackendSahi((v) => !v)}
                aria-pressed={backendSahi}
                title="Toggle SAHI overlapping 640px tiling on FastAPI YOLO11m"
                className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  backendSahi
                    ? 'border-[#0F9D91] bg-[#F0FDFA] text-[#0F9D91] dark:bg-[#134E4A]/40 dark:text-[#5EEAD4]'
                    : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]'
                }`}
              >
                SAHI: {backendSahi ? 'ON' : 'OFF'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setEditingRoi((v) => !v)}
              aria-pressed={editingRoi}
              title="Edit Runway ROI & Dep/TDZ lines (R)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                editingRoi
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]'
                  : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0]'
              }`}
            >
              <Move className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{editingRoi ? 'Done ROI' : 'Edit ROI'}</span>
            </button>

            <button
              type="button"
              onClick={captureManualSnapshot}
              title="Capture frame snapshot (S)"
              aria-label="Capture snapshot"
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#F4F6F9] px-2 py-1 text-[11px] font-medium text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] cursor-pointer whitespace-nowrap"
            >
              <Camera className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Snapshot</span>
            </button>

            <button
              type="button"
              onClick={() => setShowShortcuts((v) => !v)}
              aria-label="Keyboard shortcuts"
              aria-pressed={showShortcuts}
              title="Keyboard shortcuts (?)"
              className={`inline-flex h-7 w-7 items-center justify-center rounded border transition-colors cursor-pointer ${
                showShortcuts
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] dark:bg-[#1E3A8A]/40'
                  : 'border-[#E2E8F0] bg-[#F4F6F9] text-[#64748B] hover:text-[#172033] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
          <span className="flex-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {showMjpeg ? 'Streaming live RTSP video via FastAPI' : 'Load a video clip above to enable playback, timeline scrub, and ROI calibration'}
          </span>
        )}

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen viewport'}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen viewport'}
          className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded border border-[#E2E8F0] bg-[#F4F6F9] text-[#172033] hover:bg-slate-200/70 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#E2E8F0] cursor-pointer"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>

        {localVideoUrl && (
          <button
            type="button"
            onClick={clearLocalVideo}
            className="text-[11px] font-medium text-[#64748B] hover:text-[#DC4444] dark:text-[#94A3B8] whitespace-nowrap cursor-pointer"
          >
            Unload
          </button>
        )}
      </div>
    </div>
  );
}
