import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnalyticsView } from '../features/analytics/AnalyticsView';
import { FlightArchiveView } from '../features/archive/FlightArchiveView';
import { FodWildlifeView } from '../features/hazards/FodWildlifeView';
import { LiveMonitorView } from '../features/live-monitor/LiveMonitorView';
import { SettingsView } from '../features/settings/SettingsView';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Sidebar } from '../components/layout/Sidebar';
import { TopBar } from '../components/layout/TopBar';
import { TurnaroundView } from '../features/turnaround/TurnaroundView';
import {
  INITIAL_FLIGHT_ARCHIVE,
  INITIAL_HAZARD_ALERTS,
  INITIAL_TURNAROUNDS,
} from '../data/seedData';
import {
  buildWsTelemetryUrl,
  calculateBackoffMs,
  createBackendAlert,
  createBackendFlight,
  fetchBackendAlerts,
  fetchBackendFlights,
  fetchModelStatus,
  testBackendConnection,
  transitionBackendAlertStatus,
  type BackendModelStatus,
} from '../services/backendClient';
import type { DetectorEngineStatus } from '../services/videoDetector';
import type {
  ActiveTrack,
  AlertStatus,
  ConnectionState,
  ConnectionTestResult,
  DetectorSettings,
  FlightRecord,
  HazardAlert,
  LiveEvent,
  OperatingMode,
  OverlayConfig,
  RiskAssessment,
  RunwayId,
  TelemetrySamplePoint,
  TurnaroundAircraft,
  VideoSourceMeta,
  ViewId,
} from '../types/aviation';
import {
  appendFlightRecords,
  appendRunwayEvents,
  createInitialRunwayStore,
  deriveMonitoringState,
  isAlertUnresolved,
  MAX_ALERTS_BUFFER,
  MAX_EVENTS_BUFFER,
  MAX_FLIGHTS_BUFFER,
  type PerRunwayStore,
  shouldDedupeAlert,
  transitionHazardAlert,
} from '../utils/runwayStore';
import { advanceTurnaroundMilestone, formatUtcTime } from '../utils/simulation';
import {
  safeParseJson,
  validateDetectorSettings,
  validateTelemetryPayload,
} from '../utils/validators';

const STORAGE_KEYS = {
  darkMode: 'runwaypulse.darkMode',
  operatingMode: 'runwaypulse.operatingMode',
  backendUrl: 'runwaypulse.backendUrl',
  sidebarCollapsed: 'runwaypulse.sidebarCollapsed',
  detectorSettings: 'runwaypulse.detectorSettings',
};

function readOperatingMode(): OperatingMode {
  try {
    return localStorage.getItem(STORAGE_KEYS.operatingMode) === 'backend'
      ? 'backend'
      : 'simulation';
  } catch {
    return 'simulation';
  }
}

function getDefaultBackendUrl(): string {
  const envUrl = import.meta.env.VITE_DEFAULT_BACKEND_URL;
  if (typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.trim();
  }
  if (
    typeof window !== 'undefined' &&
    import.meta.env.VITE_SAME_ORIGIN_BACKEND === 'true'
  ) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:8000';
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val === 'true';
  } catch {
    return fallback;
  }
}

function readString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function readDetectorSettings(): DetectorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.detectorSettings);
    return validateDetectorSettings(safeParseJson(raw));
  } catch {
    return validateDetectorSettings(null);
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>('live');
  const [activeRunway, setActiveRunway] = useState<RunwayId>('RWY 27L');
  const [darkMode, setDarkMode] = useState<boolean>(() => readBool(STORAGE_KEYS.darkMode, false));
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readBool(STORAGE_KEYS.sidebarCollapsed, false)
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [operatingMode, setOperatingMode] = useState<OperatingMode>(() => readOperatingMode());
  const [backendUrl, setBackendUrl] = useState<string>(() =>
    readString(STORAGE_KEYS.backendUrl, getDefaultBackendUrl())
  );
  const [backendTestResult, setBackendTestResult] = useState<ConnectionTestResult | null>(null);
  const [backendModelStatus, setBackendModelStatus] = useState<BackendModelStatus | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('simulation_live');
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [engineStatus, setEngineStatus] = useState<DetectorEngineStatus>('initializing');

  const [overlays, setOverlays] = useState<OverlayConfig>({
    showRoi: true,
    showTdz: true,
    showTracks: true,
    showVectors: true,
  });

  const [detectorSettings, setDetectorSettings] = useState<DetectorSettings>(() =>
    readDetectorSettings()
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [utcClock, setUtcClock] = useState<string>(() => formatUtcTime(new Date()));

  // Per-runway isolated state store (preserves events, KPIs, and tracks across switches)
  const [runwayStore, setRunwayStore] = useState<PerRunwayStore>(() =>
    createInitialRunwayStore(formatUtcTime(new Date()))
  );

  const [flights, setFlights] = useState<FlightRecord[]>(INITIAL_FLIGHT_ARCHIVE);
  const [flightsTruncated, setFlightsTruncated] = useState(false);
  const [alerts, setAlerts] = useState<HazardAlert[]>(INITIAL_HAZARD_ALERTS);
  const [turnarounds, setTurnarounds] = useState<TurnaroundAircraft[]>(INITIAL_TURNAROUNDS);

  const activeRunwayRef = useRef<RunwayId>(activeRunway);
  activeRunwayRef.current = activeRunway;

  const alertsRef = useRef<HazardAlert[]>(alerts);
  alertsRef.current = alerts;

  const activeState = runwayStore[activeRunway];

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(STORAGE_KEYS.darkMode, String(darkMode));
    } catch {
      // Ignore storage quota issues
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, String(sidebarCollapsed));
    } catch {
      // Ignore storage quota issues
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.operatingMode, operatingMode);
    } catch {
      // Ignore storage quota issues
    }
  }, [operatingMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.backendUrl, backendUrl);
    } catch {
      // Ignore storage quota issues
    }
  }, [backendUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.detectorSettings, JSON.stringify(detectorSettings));
    } catch {
      // Ignore storage quota issues
    }
  }, [detectorSettings]);

  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySamplePoint[]>([]);

  const recordTelemetrySample = useCallback(
    (sample: {
      runway: RunwayId;
      fps: number;
      latencyMs: number;
      tracks: ActiveTrack[];
      tsMs: number;
    }) => {
      if (sample.fps <= 0 && sample.latencyMs <= 0) return;
      const point: TelemetrySamplePoint = {
        timestampUtc: formatUtcTime(new Date(sample.tsMs)),
        runway: sample.runway,
        fps: Number(sample.fps.toFixed(1)),
        latencyMs: Math.round(sample.latencyMs),
        aircraftCount: sample.tracks.filter((t) => t.objectClass === 'aircraft').length,
        vehicleCount: sample.tracks.filter((t) => t.objectClass === 'vehicle').length,
        wildlifeCount: sample.tracks.filter((t) => t.objectClass === 'wildlife').length,
      };
      setTelemetryHistory((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.timestampUtc === point.timestampUtc && last.runway === point.runway) {
          return [...prev.slice(0, -1), point];
        }
        return [...prev, point].slice(-60);
      });
    },
    []
  );

  // 1Hz UTC clock, staleness watchdog ticker, and live TOBT countdown
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setUtcClock(formatUtcTime(new Date(now)));
      setTurnarounds((prev) =>
        prev.map((ac) => {
          const isComplete =
            ac.currentStepIndex === ac.milestones.length - 1 &&
            Boolean(ac.milestones[ac.milestones.length - 1].completedAtUtc);
          if (isComplete) return ac;
          return { ...ac, tobtRemainingSec: ac.tobtRemainingSec - 1 };
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Live FastAPI WebSocket with exponential backoff reconnect + runtime validation
  useEffect(() => {
    if (operatingMode !== 'backend') {
      setConnectionState('simulation_live');
      setReconnectAttempt(0);
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    Promise.all([
      testBackendConnection(backendUrl),
      fetchModelStatus(backendUrl),
      fetchBackendFlights(backendUrl),
      fetchBackendAlerts(backendUrl),
    ]).then(([connRes, mStatus, remoteFlights, remoteAlerts]) => {
      if (cancelled) return;
      setBackendTestResult(connRes);
      setBackendModelStatus(mStatus);
      if (remoteFlights && remoteFlights.length > 0) {
        setFlights(remoteFlights.slice(0, MAX_FLIGHTS_BUFFER));
        setFlightsTruncated(remoteFlights.length > MAX_FLIGHTS_BUFFER);
      }
      if (remoteAlerts && remoteAlerts.length > 0) {
        setAlerts(remoteAlerts.slice(0, MAX_ALERTS_BUFFER));
      }
    });

    const wsUrl = buildWsTelemetryUrl(backendUrl);
    if (!wsUrl) {
      setConnectionState('offline');
      return;
    }

    const connect = () => {
      if (cancelled) return;
      setConnectionState('connecting');
      setReconnectAttempt(attempt);

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setConnectionState('offline');
        const delay = calculateBackoffMs(attempt);
        attempt += 1;
        setReconnectAttempt(attempt);
        retryTimer = window.setTimeout(connect, delay);
        return;
      }

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setReconnectAttempt(0);
        setConnectionState('connected');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        const raw = typeof event.data === 'string' ? safeParseJson(event.data) : null;
        const payload = validateTelemetryPayload(raw);
        if (!payload) return;

        const targetRunway: RunwayId = payload.runway ?? activeRunwayRef.current;
        const recvMs = Date.now();

        setRunwayStore((prev) => {
          const cur = prev[targetRunway];
          const nextEventsResult = payload.event
            ? appendRunwayEvents(cur.events, [payload.event], cur.eventsTruncated, MAX_EVENTS_BUFFER)
            : { events: cur.events, truncated: cur.eventsTruncated };

          return {
            ...prev,
            [targetRunway]: {
              ...cur,
              tracks: payload.activeTracks ?? cur.tracks,
              latencyMs: payload.latencyMs ?? cur.latencyMs,
              fps: payload.fps ?? cur.fps,
              lastRotSec: payload.lastRotSec ?? cur.lastRotSec,
              riskAssessment: payload.risk ?? cur.riskAssessment,
              events: nextEventsResult.events,
              eventsTruncated: nextEventsResult.truncated,
              lastUpdatedMs: recvMs,
            },
          };
        });

        if (payload.fps !== undefined || payload.latencyMs !== undefined) {
          recordTelemetrySample({
            runway: targetRunway,
            fps: payload.fps ?? 0,
            latencyMs: payload.latencyMs ?? 0,
            tracks: payload.activeTracks ?? [],
            tsMs: recvMs,
          });
        }
      };

      ws.onerror = () => {
        if (!cancelled) setConnectionState('offline');
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnectionState('offline');
        const delay = calculateBackoffMs(attempt);
        attempt += 1;
        setReconnectAttempt(attempt);
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [operatingMode, backendUrl]);

  const handleDetectionUpdate = useCallback(
    (payload: {
      runway: RunwayId;
      tracks: ActiveTrack[];
      inferenceMs: number;
      fps: number;
      events: LiveEvent[];
      completions: FlightRecord[];
      engine: DetectorEngineStatus;
      risk: RiskAssessment;
      heartbeatMs?: number;
    }) => {
      // Drop stale async updates from an inactive runway switch
      if (payload.runway !== activeRunwayRef.current) return;

      setEngineStatus(payload.engine);
      if (payload.engine === 'backend_onnx') {
        setConnectionState('connected');
      }

      setRunwayStore((prev) => {
        const cur = prev[payload.runway];
        const nextEventsResult = appendRunwayEvents(
          cur.events,
          payload.events,
          cur.eventsTruncated,
          MAX_EVENTS_BUFFER
        );
        const latestRot = payload.completions[0]?.rotSec;
        return {
          ...prev,
          [payload.runway]: {
            ...cur,
            tracks: payload.tracks,
            latencyMs: payload.inferenceMs,
            fps: payload.fps,
            riskAssessment: payload.risk,
            events: nextEventsResult.events,
            eventsTruncated: nextEventsResult.truncated,
            lastRotSec: latestRot ?? cur.lastRotSec,
            lastUpdatedMs: payload.heartbeatMs !== undefined ? payload.heartbeatMs : cur.lastUpdatedMs,
          },
        };
      });

      recordTelemetrySample({
        runway: payload.runway,
        fps: payload.fps,
        latencyMs: payload.inferenceMs,
        tracks: payload.tracks,
        tsMs: payload.heartbeatMs ?? Date.now(),
      });

      if (payload.completions.length > 0) {
        setFlights((prev) => {
          const res = appendFlightRecords(
            prev,
            payload.completions,
            flightsTruncated,
            MAX_FLIGHTS_BUFFER
          );
          if (res.truncated) setFlightsTruncated(true);
          return res.items;
        });
        if (operatingMode === 'backend') {
          payload.completions.forEach((rec) => {
            void createBackendFlight(backendUrl, rec);
          });
        }
      }
    },
    [flightsTruncated, operatingMode, backendUrl]
  );

  const handleVideoStatusChange = useCallback(
    (payload: {
      runway: RunwayId;
      videoSource: VideoSourceMeta | null;
      videoPaused: boolean;
      videoBuffering: boolean;
    }) => {
      setRunwayStore((prev) => {
        const cur = prev[payload.runway];
        return {
          ...prev,
          [payload.runway]: {
            ...cur,
            videoSource: payload.videoSource,
            videoPaused: payload.videoPaused,
            videoBuffering: payload.videoBuffering,
            lastUpdatedMs: payload.videoSource ? cur.lastUpdatedMs : null,
          },
        };
      });
    },
    []
  );

  const handleSnapshotCaptured = useCallback((record: FlightRecord) => {
    setFlights((prev) => {
      const res = appendFlightRecords(prev, [record], flightsTruncated, MAX_FLIGHTS_BUFFER);
      if (res.truncated) setFlightsTruncated(true);
      return res.items;
    });
    if (operatingMode === 'backend') {
      void createBackendFlight(backendUrl, record);
    }
    setRunwayStore((prev) => {
      const cur = prev[record.runway];
      const nextEv: LiveEvent = {
        id: `evt-snap-${record.id}`,
        timestampUtc: record.timestampUtc,
        trackId: record.trackId,
        message: `Snapshot saved to Flight Archive (${record.exitTaxiway})`,
        runway: record.runway,
        severity: record.status === 'Alert' ? 'critical' : 'success',
      };
      const merged = appendRunwayEvents(cur.events, [nextEv], cur.eventsTruncated, MAX_EVENTS_BUFFER);
      return {
        ...prev,
        [record.runway]: { ...cur, events: merged.events, eventsTruncated: merged.truncated },
      };
    });
  }, [flightsTruncated, operatingMode, backendUrl]);

  const handleAutoIncursionAlert = useCallback(
    (alert: HazardAlert) => {
      const dedupeKey = alert.dedupeKey ?? `${alert.category}:${alert.sector}`;
      const tsMs = alert.lastTriggeredMs ?? Date.now();

      setAlerts((prev) => {
        if (shouldDedupeAlert(prev, dedupeKey, tsMs)) return prev;
        if (operatingMode === 'backend') {
          void createBackendAlert(backendUrl, alert);
        }
        return [alert, ...prev].slice(0, MAX_ALERTS_BUFFER);
      });

      setRunwayStore((prev) => {
        const target = activeRunwayRef.current;
        const cur = prev[target];
        const nextEv: LiveEvent = {
          id: `evt-auto-inc-${alert.id}`,
          timestampUtc: alert.timestampUtc,
          trackId: alert.category.toUpperCase(),
          message: `Evidence auto-saved to Safety queue: ${alert.title}`,
          runway: target,
          severity: 'critical',
        };
        const merged = appendRunwayEvents(cur.events, [nextEv], cur.eventsTruncated, MAX_EVENTS_BUFFER);
        return {
          ...prev,
          [target]: { ...cur, events: merged.events, eventsTruncated: merged.truncated },
        };
      });
    },
    [operatingMode, backendUrl]
  );

  // Switch runway WITHOUT wiping per-runway history or KPIs
  const handleSelectRunway = useCallback((runway: RunwayId) => {
    setActiveRunway(runway);
  }, []);

  const handleToggleOverlay = useCallback((key: keyof OverlayConfig) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleTransitionAlert = useCallback(
    (
      id: string,
      nextStatus: AlertStatus,
      options?: { note?: string; confirmReopen?: boolean }
    ): { ok: boolean; error?: string } => {
      // Validate synchronously against current ref so React 19 updater batching
      // never returns a stale "Alert not found." result.
      const target = alertsRef.current.find((alert) => alert.id === id);
      if (!target) {
        return { ok: false, error: 'Alert not found.' };
      }

      const nowUtc = formatUtcTime(new Date());
      const res = transitionHazardAlert(target, {
        nextStatus,
        nowUtc,
        note: options?.note,
        confirmReopen: options?.confirmReopen,
      });

      if (!res.ok) {
        return { ok: false, error: res.error };
      }

      setAlerts((prev) => prev.map((alert) => (alert.id === id ? res.alert : alert)));
      if (operatingMode === 'backend' && target.source !== 'demo') {
        void transitionBackendAlertStatus(backendUrl, id, {
          nextStatus,
          note: options?.note,
          confirmReopen: options?.confirmReopen,
        });
      }
      return { ok: true };
    },
    [operatingMode, backendUrl]
  );

  const handleAdvanceMilestone = useCallback((id: string) => {
    const nowUtc = formatUtcTime(new Date());
    setTurnarounds((prev) =>
      prev.map((ac) => (ac.id === id ? advanceTurnaroundMilestone(ac, nowUtc) : ac))
    );
  }, []);

  const handleResetSimulation = useCallback(() => {
    const nowUtc = formatUtcTime(new Date());
    setRunwayStore(createInitialRunwayStore(nowUtc));
    setDetectorSettings(validateDetectorSettings(null));
    setFlights(INITIAL_FLIGHT_ARCHIVE);
    setFlightsTruncated(false);
    setAlerts(INITIAL_HAZARD_ALERTS);
    setTurnarounds(INITIAL_TURNAROUNDS);
    setTelemetryHistory([]);
    setOperatingMode('simulation');
    setReconnectAttempt(0);
  }, []);

  const openAlertsCount = useMemo(
    () => alerts.filter((a) => isAlertUnresolved(a.status)).length,
    [alerts]
  );

  const activeIncursionCount = useMemo(
    () => (activeState.riskAssessment.level === 'INCURSION' ? 1 : 0),
    [activeState.riskAssessment.level]
  );

  const monitoringState = useMemo(
    () =>
      deriveMonitoringState({
        operatingMode,
        connectionState,
        engineStatus,
        hasVideoSource: Boolean(activeState.videoSource),
        videoPaused: activeState.videoPaused,
        videoBuffering: activeState.videoBuffering,
        lastUpdatedMs: activeState.lastUpdatedMs,
        nowMs,
      }),
    [
      operatingMode,
      connectionState,
      engineStatus,
      activeState.videoSource,
      activeState.videoPaused,
      activeState.videoBuffering,
      activeState.lastUpdatedMs,
      nowMs,
    ]
  );

  const activeRunwayFlights = useMemo(
    () => flights.filter((f) => f.runway === activeRunway),
    [flights, activeRunway]
  );

  const activeRunwayLastRotSec = useMemo(() => {
    if (activeState.lastRotSec > 0) return activeState.lastRotSec;
    const latest = activeRunwayFlights.find((f) => f.rotSec > 0 && f.operation !== 'Incursion');
    return latest?.rotSec ?? 0;
  }, [activeState.lastRotSec, activeRunwayFlights]);

  const lastTelemetryAgeSec =
    activeState.lastUpdatedMs !== null
      ? Math.max(0, Math.floor((nowMs - activeState.lastUpdatedMs) / 1000))
      : null;

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#172033] dark:bg-[#0B111E] dark:text-[#E2E8F0]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        openAlertsCount={openAlertsCount + activeIncursionCount}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeRunway={activeRunway}
          onSelectRunway={handleSelectRunway}
          utcClock={utcClock}
          monitoringState={monitoringState}
          operatingMode={operatingMode}
          reconnectAttempt={reconnectAttempt}
          lastTelemetryAgeSec={lastTelemetryAgeSec}
          latencyMs={activeState.latencyMs}
          fps={activeState.fps}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSettings={() => setActiveView('settings')}
        />

        <main className="flex-1 px-4 py-4 lg:px-5 lg:py-4">
          <div className="mx-auto w-full max-w-[1680px]">
            <ErrorBoundary key={activeView} fallbackTitle="This view encountered a rendering error">
              {activeView === 'live' && (
                <LiveMonitorView
                  runway={activeRunway}
                  tracks={activeState.tracks}
                  events={activeState.events}
                  eventsTruncated={activeState.eventsTruncated}
                  overlays={overlays}
                  onToggleOverlay={handleToggleOverlay}
                  movementsToday={activeRunwayFlights.length}
                  lastRotSec={activeRunwayLastRotSec}
                  latencyMs={activeState.latencyMs}
                  fps={activeState.fps}
                  activeAlertsCount={openAlertsCount + activeIncursionCount}
                  operatingMode={operatingMode}
                  monitoringState={monitoringState}
                  backendUrl={backendUrl}
                  connectionState={connectionState}
                  engineStatus={engineStatus}
                  detectorSettings={detectorSettings}
                  onUpdateDetectorSettings={setDetectorSettings}
                  riskAssessment={activeState.riskAssessment}
                  onSwitchToSimulation={() => setOperatingMode('simulation')}
                  onOpenAlerts={() => setActiveView('fod')}
                  onDetectionUpdate={handleDetectionUpdate}
                  onVideoStatusChange={handleVideoStatusChange}
                  onSnapshotCaptured={handleSnapshotCaptured}
                  onAutoIncursionAlert={handleAutoIncursionAlert}
                />
              )}

              {activeView === 'analytics' && (
                <AnalyticsView
                  flights={flights}
                  alerts={alerts}
                  telemetryHistory={telemetryHistory}
                  liveFps={activeState.fps}
                  liveLatencyMs={activeState.latencyMs}
                />
              )}

              {activeView === 'archive' && (
                <FlightArchiveView flights={flights} flightsTruncated={flightsTruncated} />
              )}

              {activeView === 'fod' && (
                <FodWildlifeView alerts={alerts} onTransitionAlert={handleTransitionAlert} />
              )}

              {activeView === 'turnaround' && (
                <TurnaroundView
                  aircraft={turnarounds}
                  onAdvanceMilestone={handleAdvanceMilestone}
                />
              )}

              {activeView === 'settings' && (
                <SettingsView
                  operatingMode={operatingMode}
                  onChangeMode={setOperatingMode}
                  backendUrl={backendUrl}
                  onSaveBackendUrl={setBackendUrl}
                  testResult={backendTestResult}
                  modelStatus={backendModelStatus}
                  onUpdateBackendStatus={(res, mStatus) => {
                    setBackendTestResult(res);
                    setBackendModelStatus(mStatus);
                  }}
                  onResetSimulation={handleResetSimulation}
                  detectorSettings={detectorSettings}
                  onUpdateDetectorSettings={setDetectorSettings}
                  overlays={overlays}
                  onToggleOverlay={handleToggleOverlay}
                  activeRunway={activeRunway}
                  onSelectRunway={handleSelectRunway}
                  sidebarCollapsed={sidebarCollapsed}
                  onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
                  darkMode={darkMode}
                  onToggleDarkMode={() => setDarkMode((d) => !d)}
                  diagnosticSnapshot={{
                    activeRunway,
                    operatingMode,
                    monitoringState,
                    backendUrl,
                    latencyMs: activeState.latencyMs,
                    fps: activeState.fps,
                    utcClock,
                    buffers: {
                      events: activeState.events.length,
                      flights: flights.length,
                      alerts: alerts.length,
                    },
                  }}
                />
              )}
            </ErrorBoundary>
          </div>
        </main>

        {/* Persistent engineering status bar */}
        <footer
          aria-label="System telemetry status bar"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 py-1.5 font-mono text-[10px] text-[#64748B] lg:px-6 dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
            <span>{activeRunway}</span>
            <span aria-hidden="true">·</span>
            <span>STATE: {monitoringState}</span>
            <span aria-hidden="true">·</span>
            <span>MODE: {operatingMode === 'backend' ? 'BACKEND' : 'LOCAL CV'}</span>
            <span aria-hidden="true">·</span>
            <span>CAL: UNCALIBRATED</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
            <span>
              BUF: E{activeState.events.length}/{MAX_EVENTS_BUFFER} F{flights.length}/{MAX_FLIGHTS_BUFFER} A{alerts.length}/{MAX_ALERTS_BUFFER}
            </span>
            <span aria-hidden="true">·</span>
            <span>{utcClock} UTC</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
