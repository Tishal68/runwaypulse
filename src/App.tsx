import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnalyticsView } from './components/AnalyticsView';
import { FlightArchiveView } from './components/FlightArchiveView';
import { FodWildlifeView } from './components/FodWildlifeView';
import { LiveMonitorView } from './components/LiveMonitorView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { TurnaroundView } from './components/TurnaroundView';
import {
  INITIAL_FLIGHT_ARCHIVE,
  INITIAL_HAZARD_ALERTS,
  INITIAL_TURNAROUNDS,
} from './data/seedData';
import {
  buildWsTelemetryUrl,
  fetchBackendAlerts,
  fetchBackendFlights,
} from './services/backendClient';
import type { DetectorEngineStatus } from './services/videoDetector';
import type {
  ActiveTrack,
  BackendTelemetryPayload,
  ConnectionState,
  DetectorSettings,
  FlightRecord,
  HazardAlert,
  LiveEvent,
  OperatingMode,
  OverlayConfig,
  RiskAssessment,
  RunwayId,
  TurnaroundAircraft,
  ViewId,
} from './types/aviation';
import { DEFAULT_DETECTOR_SETTINGS } from './utils/cvTracker';
import {
  advanceTurnaroundMilestone,
  formatUtcTime,
  transitionAlertStatus,
} from './utils/simulation';

const STORAGE_KEYS = {
  darkMode: 'runwaypulse.darkMode',
  backendUrl: 'runwaypulse.backendUrl',
  sidebarCollapsed: 'runwaypulse.sidebarCollapsed',
  detectorSettings: 'runwaypulse.detectorSettings',
};

const INITIAL_RISK: RiskAssessment = {
  level: 'CLEAR',
  reason: 'Runway surface clear · scanning incoming frames',
  minSeparationPct: null,
  surfaceAircraftCount: 0,
  airborneAircraftCount: 0,
  vehicleCount: 0,
  wildlifeCount: 0,
  conflictTrackIds: [],
  persistenceFrames: 0,
};

function readDetectorSettings(): DetectorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.detectorSettings);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DetectorSettings>;
      return { ...DEFAULT_DETECTOR_SETTINGS, ...parsed };
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_DETECTOR_SETTINGS;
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

function buildInitialEvents(runway: RunwayId): LiveEvent[] {
  const nowUtc = formatUtcTime(new Date());
  return [
    {
      id: `evt-boot-${runway}`,
      timestampUtc: nowUtc,
      trackId: 'SYSTEM',
      message: `Initialized real-time CV monitor on ${runway}`,
      runway,
      severity: 'info',
    },
  ];
}

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>('live');
  const [activeRunway, setActiveRunway] = useState<RunwayId>('RWY 27L');
  const [darkMode, setDarkMode] = useState<boolean>(() => readBool(STORAGE_KEYS.darkMode, false));
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readBool(STORAGE_KEYS.sidebarCollapsed, false)
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [operatingMode, setOperatingMode] = useState<OperatingMode>('simulation');
  const [backendUrl, setBackendUrl] = useState<string>(() =>
    readString(STORAGE_KEYS.backendUrl, 'http://localhost:8000')
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>('simulation_live');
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
  const [riskAssessment, setRiskAssessment] = useState<RiskAssessment>(INITIAL_RISK);

  const [utcClock, setUtcClock] = useState<string>(() => formatUtcTime(new Date()));
  const [tracks, setTracks] = useState<ActiveTrack[]>([]);
  const [events, setEvents] = useState<LiveEvent[]>(() => buildInitialEvents('RWY 27L'));
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [fps, setFps] = useState<number>(0);
  const [lastRotSec, setLastRotSec] = useState<number>(46.2);

  const [flights, setFlights] = useState<FlightRecord[]>(INITIAL_FLIGHT_ARCHIVE);
  const [alerts, setAlerts] = useState<HazardAlert[]>(INITIAL_HAZARD_ALERTS);
  const [turnarounds, setTurnarounds] = useState<TurnaroundAircraft[]>(INITIAL_TURNAROUNDS);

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

  // 1Hz UTC clock and live TOBT countdown
  useEffect(() => {
    const id = window.setInterval(() => {
      setUtcClock(formatUtcTime(new Date()));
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

  // Live FastAPI WebSocket + REST integration
  useEffect(() => {
    if (operatingMode !== 'backend') {
      setConnectionState('simulation_live');
      return;
    }

    let cancelled = false;
    setConnectionState('connecting');

    Promise.all([fetchBackendFlights(backendUrl), fetchBackendAlerts(backendUrl)]).then(
      ([remoteFlights, remoteAlerts]) => {
        if (cancelled) return;
        if (remoteFlights && remoteFlights.length > 0) {
          setFlights(remoteFlights);
        }
        if (remoteAlerts && remoteAlerts.length > 0) {
          setAlerts(remoteAlerts);
        }
      }
    );

    const wsUrl = buildWsTelemetryUrl(backendUrl);
    if (!wsUrl) {
      setConnectionState('offline');
      return;
    }

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        if (!cancelled) setConnectionState('connected');
      };
      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(event.data) as BackendTelemetryPayload;
          if (payload.latencyMs !== undefined) setLatencyMs(payload.latencyMs);
          if (payload.fps !== undefined) setFps(payload.fps);
          if (payload.lastRotSec !== undefined) setLastRotSec(payload.lastRotSec);
          if (payload.activeTracks) setTracks(payload.activeTracks);
          if (payload.event) {
            setEvents((prev) => [payload.event!, ...prev].slice(0, 30));
          }
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onerror = () => {
        if (!cancelled) setConnectionState('offline');
      };
      ws.onclose = () => {
        if (!cancelled) setConnectionState('offline');
      };
    } catch {
      setConnectionState('offline');
    }

    return () => {
      cancelled = true;
      ws?.close();
    };
  }, [operatingMode, backendUrl]);

  const handleDetectionUpdate = useCallback(
    (payload: {
      tracks: ActiveTrack[];
      inferenceMs: number;
      fps: number;
      events: LiveEvent[];
      completions: FlightRecord[];
      engine: DetectorEngineStatus;
      risk: RiskAssessment;
    }) => {
      setTracks(payload.tracks);
      setLatencyMs(payload.inferenceMs);
      setFps(payload.fps);
      setEngineStatus(payload.engine);
      setRiskAssessment(payload.risk);

      if (payload.events.length > 0) {
        setEvents((prev) => [...payload.events, ...prev].slice(0, 30));
      }
      if (payload.completions.length > 0) {
        const latestRot = payload.completions[0]?.rotSec;
        if (latestRot) setLastRotSec(latestRot);
        setFlights((prev) => [...payload.completions, ...prev].slice(0, 60));
      }
    },
    []
  );

  const handleSnapshotCaptured = useCallback((record: FlightRecord) => {
    setFlights((prev) => [record, ...prev].slice(0, 60));
    setEvents((prev) =>
      [
        {
          id: `evt-snap-${record.id}`,
          timestampUtc: record.timestampUtc,
          trackId: record.trackId,
          message: `Snapshot saved to Flight Archive (${record.exitTaxiway})`,
          runway: record.runway,
          severity: record.status === 'Alert' ? 'critical' as const : 'success' as const,
        },
        ...prev,
      ].slice(0, 30)
    );
  }, []);

  const handleAutoIncursionAlert = useCallback((alert: HazardAlert) => {
    setAlerts((prev) => [alert, ...prev].slice(0, 40));
    setEvents((prev) =>
      [
        {
          id: `evt-auto-inc-${alert.id}`,
          timestampUtc: alert.timestampUtc,
          trackId: alert.category.toUpperCase(),
          message: `Evidence auto-saved to Safety queue: ${alert.title}`,
          runway: activeRunway,
          severity: 'critical' as const,
        },
        ...prev,
      ].slice(0, 30)
    );
  }, [activeRunway]);

  const handleSelectRunway = useCallback((runway: RunwayId) => {
    setActiveRunway(runway);
    setTracks([]);
    setRiskAssessment(INITIAL_RISK);
    setEvents(buildInitialEvents(runway));
  }, []);

  const handleToggleOverlay = useCallback((key: keyof OverlayConfig) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleDispatchAlert = useCallback((id: string) => {
    const nowUtc = formatUtcTime(new Date());
    setAlerts((prev) =>
      prev.map((alert) => {
        if (alert.id !== id) return alert;
        const nextStatus = transitionAlertStatus(alert.status);
        return {
          ...alert,
          status: nextStatus,
          dispatchedUnit:
            nextStatus === 'Open'
              ? undefined
              : alert.dispatchedUnit ??
                (alert.category === 'Wildlife' ? 'Wildlife-2' : 'OPS-Unit 1'),
          updatedAtUtc: nowUtc,
        };
      })
    );
  }, []);

  const handleAdvanceMilestone = useCallback((id: string) => {
    const nowUtc = formatUtcTime(new Date());
    setTurnarounds((prev) =>
      prev.map((ac) => (ac.id === id ? advanceTurnaroundMilestone(ac, nowUtc) : ac))
    );
  }, []);

  const handleResetSimulation = useCallback(() => {
    setTracks([]);
    setRiskAssessment(INITIAL_RISK);
    setDetectorSettings(DEFAULT_DETECTOR_SETTINGS);
    setEvents(buildInitialEvents(activeRunway));
    setFlights(INITIAL_FLIGHT_ARCHIVE);
    setAlerts(INITIAL_HAZARD_ALERTS);
    setTurnarounds(INITIAL_TURNAROUNDS);
    setOperatingMode('simulation');
    setLatencyMs(0);
    setFps(0);
  }, [activeRunway]);

  const openAlertsCount = useMemo(
    () => alerts.filter((a) => a.status !== 'Cleared').length,
    [alerts]
  );

  const activeIncursionCount = useMemo(
    () => (riskAssessment.level === 'INCURSION' ? 1 : 0),
    [riskAssessment.level]
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#0F172A] dark:bg-[#090E1A] dark:text-[#F1F5F9]">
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
          connectionState={connectionState}
          latencyMs={latencyMs}
          fps={fps}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSettings={() => setActiveView('settings')}
        />

        <main className="flex-1 px-4 py-5 lg:px-6 lg:py-6">
          <div className="mx-auto w-full max-w-[1440px]">
            {activeView === 'live' && (
              <LiveMonitorView
                runway={activeRunway}
                tracks={tracks}
                events={events}
                overlays={overlays}
                onToggleOverlay={handleToggleOverlay}
                movementsToday={flights.length}
                lastRotSec={lastRotSec}
                latencyMs={latencyMs}
                activeAlertsCount={openAlertsCount + activeIncursionCount}
                operatingMode={operatingMode}
                backendUrl={backendUrl}
                connectionState={connectionState}
                engineStatus={engineStatus}
                detectorSettings={detectorSettings}
                onUpdateDetectorSettings={setDetectorSettings}
                riskAssessment={riskAssessment}
                onSwitchToSimulation={() => setOperatingMode('simulation')}
                onOpenAlerts={() => setActiveView('fod')}
                onDetectionUpdate={handleDetectionUpdate}
                onSnapshotCaptured={handleSnapshotCaptured}
                onAutoIncursionAlert={handleAutoIncursionAlert}
              />
            )}

            {activeView === 'analytics' && (
              <AnalyticsView flights={flights} alerts={alerts} />
            )}

            {activeView === 'archive' && <FlightArchiveView flights={flights} />}

            {activeView === 'fod' && (
              <FodWildlifeView alerts={alerts} onDispatchAlert={handleDispatchAlert} />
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
                onResetSimulation={handleResetSimulation}
                detectorSettings={detectorSettings}
                onUpdateDetectorSettings={setDetectorSettings}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
