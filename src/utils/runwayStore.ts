import type {
  AlertStatus,
  ConnectionState,
  HazardAlert,
  LiveEvent,
  MonitoringState,
  OperatingMode,
  RiskAssessment,
  RunwayId,
  RunwayState,
} from '../types/aviation';
import type { DetectorEngineStatus } from '../services/videoDetector';

export const MAX_EVENTS_BUFFER = 200;
export const MAX_FLIGHTS_BUFFER = 500;
export const MAX_ALERTS_BUFFER = 100;
export const STALE_THRESHOLD_MS = 5000;
export const ALERT_DEDUPE_COOLDOWN_MS = 30000;

export const EMPTY_RISK: RiskAssessment = {
  level: 'CLEAR',
  reason: 'Awaiting video frames · risk evaluation on standby',
  minSeparationPct: null,
  surfaceAircraftCount: 0,
  airborneAircraftCount: 0,
  vehicleCount: 0,
  wildlifeCount: 0,
  conflictTrackIds: [],
  persistenceFrames: 0,
};

export function createInitialRunwayState(runway: RunwayId, bootUtc: string): RunwayState {
  return {
    runway,
    tracks: [],
    events: [
      {
        id: `evt-boot-${runway}`,
        timestampUtc: bootUtc,
        trackId: 'SYSTEM',
        message: `Initialized monitoring state buffer for ${runway}`,
        runway,
        severity: 'info',
      },
    ],
    eventsTruncated: false,
    riskAssessment: EMPTY_RISK,
    lastRotSec: 0,
    latencyMs: 0,
    fps: 0,
    lastUpdatedMs: null,
    videoSource: null,
    videoPaused: false,
    videoBuffering: false,
  };
}

export type PerRunwayStore = Record<RunwayId, RunwayState>;

export function createInitialRunwayStore(bootUtc: string): PerRunwayStore {
  return {
    'RWY 27L': createInitialRunwayState('RWY 27L', bootUtc),
    'RWY 09R': createInitialRunwayState('RWY 09R', bootUtc),
  };
}

/**
 * Prepends new live events into a bounded ring buffer and signals when older entries roll off.
 */
export function appendRunwayEvents(
  existing: LiveEvent[],
  incoming: LiveEvent[],
  alreadyTruncated: boolean,
  cap = MAX_EVENTS_BUFFER
): { events: LiveEvent[]; truncated: boolean } {
  if (incoming.length === 0) return { events: existing, truncated: alreadyTruncated };
  const existingIds = new Set(existing.map((e) => e.id));
  const uniqueIncoming: LiveEvent[] = [];
  for (const ev of incoming) {
    if (!existingIds.has(ev.id)) {
      existingIds.add(ev.id);
      uniqueIncoming.push(ev);
    }
  }
  if (uniqueIncoming.length === 0) return { events: existing, truncated: alreadyTruncated };
  const combined = [...uniqueIncoming, ...existing];
  if (combined.length > cap) {
    return { events: combined.slice(0, cap), truncated: true };
  }
  return { events: combined, truncated: alreadyTruncated };
}

/**
 * Prepends new flight records into a bounded ring buffer and flags truncation.
 */
export function appendFlightRecords<T>(
  existing: T[],
  incoming: T[],
  alreadyTruncated: boolean,
  cap = MAX_FLIGHTS_BUFFER
): { items: T[]; truncated: boolean } {
  if (incoming.length === 0) return { items: existing, truncated: alreadyTruncated };
  const combined = [...incoming, ...existing];
  if (combined.length > cap) {
    return { items: combined.slice(0, cap), truncated: true };
  }
  return { items: combined, truncated: alreadyTruncated };
}

export interface MonitoringStateInput {
  operatingMode: OperatingMode;
  connectionState: ConnectionState;
  engineStatus: DetectorEngineStatus;
  hasVideoSource: boolean;
  videoPaused: boolean;
  videoBuffering: boolean;
  lastUpdatedMs: number | null;
  nowMs: number;
  staleThresholdMs?: number;
}

/**
 * Pure monitoring state machine replacing static "LIVE" badges.
 */
export function deriveMonitoringState(input: MonitoringStateInput): MonitoringState {
  const threshold = input.staleThresholdMs ?? STALE_THRESHOLD_MS;

  if (input.operatingMode === 'backend') {
    if (input.connectionState === 'offline') return 'OFFLINE';
    if (input.connectionState === 'connecting') return 'BUFFERING';
    if (input.connectionState === 'connected') {
      if (input.hasVideoSource) {
        if (input.videoBuffering) return 'BUFFERING';
        if (input.videoPaused) return 'PAUSED';
      }
      if (input.lastUpdatedMs === null) return 'BUFFERING';
      if (input.nowMs - input.lastUpdatedMs > threshold) return 'STALE';
      return 'BACKEND_LIVE';
    }
    return 'OFFLINE';
  }

  // Local browser CV mode
  if (!input.hasVideoSource) return 'NO_FEED';
  if (input.engineStatus === 'initializing') return 'MODEL_LOADING';
  if (input.videoBuffering) return 'BUFFERING';
  if (input.videoPaused) return 'PAUSED';
  if (input.lastUpdatedMs !== null && input.nowMs - input.lastUpdatedMs > threshold) {
    return 'STALE';
  }
  if (input.lastUpdatedMs === null) return 'BUFFERING';
  return 'LOCAL_CV_LIVE';
}

export interface AlertTransitionRequest {
  nextStatus: AlertStatus;
  nowUtc: string;
  note?: string;
  confirmReopen?: boolean;
}

/**
 * Enforces explicit, auditable alert triage transitions:
 * Open -> Acknowledged -> Dispatched -> Resolved (note required) -> Open (confirmation required).
 */
export function transitionHazardAlert(
  alert: HazardAlert,
  req: AlertTransitionRequest
): { ok: true; alert: HazardAlert } | { ok: false; error: string } {
  const allowedTargets: Record<AlertStatus, AlertStatus[]> = {
    Open: ['Acknowledged', 'Dispatched'],
    Acknowledged: ['Dispatched', 'Resolved'],
    Dispatched: ['Resolved'],
    Resolved: ['Open'],
  };

  if (!allowedTargets[alert.status].includes(req.nextStatus)) {
    return {
      ok: false,
      error: `Invalid transition from ${alert.status} to ${req.nextStatus}.`,
    };
  }

  const trimmedNote = req.note?.trim();

  if (req.nextStatus === 'Resolved' && !trimmedNote) {
    return {
      ok: false,
      error: 'A brief resolution note is required before resolving an alert.',
    };
  }

  if (alert.status === 'Resolved' && req.nextStatus === 'Open' && !req.confirmReopen) {
    return {
      ok: false,
      error: 'Confirmation is required to reopen a resolved alert.',
    };
  }

  const unit =
    req.nextStatus === 'Open'
      ? undefined
      : req.nextStatus === 'Dispatched'
      ? alert.dispatchedUnit ??
        (alert.category === 'Wildlife' ? 'Wildlife-2' : 'OPS-Unit 1')
      : alert.dispatchedUnit;

  const auditEntry = {
    timestampUtc: req.nowUtc,
    action: `${alert.status} → ${req.nextStatus}`,
    note: trimmedNote || (unit && req.nextStatus === 'Dispatched' ? `Assigned ${unit}` : undefined),
  };

  const prevTrail = alert.auditTrail ?? [];

  return {
    ok: true,
    alert: {
      ...alert,
      status: req.nextStatus,
      dispatchedUnit: unit,
      updatedAtUtc: req.nowUtc,
      auditTrail: [...prevTrail, auditEntry],
    },
  };
}

/**
 * Checks whether an incoming hazard alert should be deduplicated due to cooldown.
 */
export function shouldDedupeAlert(
  existingAlerts: HazardAlert[],
  dedupeKey: string,
  nowMs: number,
  cooldownMs = ALERT_DEDUPE_COOLDOWN_MS
): boolean {
  return existingAlerts.some((alert) => {
    if (alert.status === 'Resolved') return false;
    const key = alert.dedupeKey ?? `${alert.category}:${alert.sector}`;
    if (key !== dedupeKey) return false;
    const lastMs = alert.lastTriggeredMs ?? 0;
    return nowMs - lastMs < cooldownMs;
  });
}

export function isAlertUnresolved(status: AlertStatus): boolean {
  return status !== 'Resolved';
}
