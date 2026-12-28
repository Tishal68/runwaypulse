import type {
  ActiveTrack,
  AlertStatus,
  FlightFilter,
  FlightRecord,
  LiveEvent,
  RunwayId,
  TouchdownQuality,
  TurnaroundAircraft,
} from '../types/aviation';

export interface SimulationState {
  runway: RunwayId;
  tracks: ActiveTrack[];
  events: LiveEvent[];
  recentCompletions: FlightRecord[];
  movementsToday: number;
  lastRotSec: number;
  latencyMs: number;
  fps: number;
  cycleCount: number;
  elapsedSec: number;
}

const CALLSIGNS = [
  { callsign: 'UAL412', type: 'B737-800' },
  { callsign: 'DAL889', type: 'A321neo' },
  { callsign: 'BAW178', type: 'B777-300ER' },
  { callsign: 'AAL204', type: 'B787-9' },
  { callsign: 'SWA615', type: 'B737 MAX 8' },
  { callsign: 'AFR022', type: 'A350-900' },
  { callsign: 'DLH440', type: 'A330-300' },
  { callsign: 'JBU519', type: 'A220-300' },
];

export function formatUtcTime(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatRot(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.0';
  return seconds.toFixed(1);
}

export function formatCountdown(totalSeconds: number): string {
  const isNegative = totalSeconds < 0;
  const abs = Math.abs(Math.round(totalSeconds));
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  const ss = String(abs % 60).padStart(2, '0');
  return isNegative ? `-${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Perspective scale factor from far horizon (small) to near threshold (large).
 */
export function computePerspectiveScale(yPercent: number, horizonY: number): number {
  const clamped = Math.max(0, Math.min(1, (yPercent - horizonY) / (95 - horizonY)));
  return 0.24 + clamped * clamped * 0.96;
}

export function transitionAlertStatus(status: AlertStatus): AlertStatus {
  if (status === 'Open') return 'Dispatched';
  if (status === 'Dispatched') return 'Cleared';
  return 'Open';
}

export function filterFlights(
  flights: FlightRecord[],
  query: string,
  operation: FlightFilter
): FlightRecord[] {
  const q = query.trim().toLowerCase();
  return flights.filter((f) => {
    const matchesOp = operation === 'All' || f.operation === operation;
    if (!matchesOp) return false;
    if (!q) return true;
    return (
      f.trackId.toLowerCase().includes(q) ||
      f.callsign.toLowerCase().includes(q) ||
      f.aircraftType.toLowerCase().includes(q) ||
      f.runway.toLowerCase().includes(q) ||
      f.exitTaxiway.toLowerCase().includes(q)
    );
  });
}

export function advanceTurnaroundMilestone(
  aircraft: TurnaroundAircraft,
  nowUtc: string
): TurnaroundAircraft {
  const nextIndex = Math.min(aircraft.milestones.length - 1, aircraft.currentStepIndex + 1);
  if (nextIndex === aircraft.currentStepIndex && aircraft.milestones[nextIndex].completedAtUtc) {
    return aircraft;
  }

  const milestones = aircraft.milestones.map((m, idx) => {
    if (idx <= aircraft.currentStepIndex) {
      return { ...m, active: false, completedAtUtc: m.completedAtUtc ?? nowUtc };
    }
    if (idx === nextIndex) {
      return { ...m, active: nextIndex < aircraft.milestones.length - 1, completedAtUtc: nextIndex === aircraft.milestones.length - 1 ? nowUtc : m.completedAtUtc };
    }
    return { ...m, active: false };
  });

  return {
    ...aircraft,
    currentStepIndex: nextIndex,
    milestones,
  };
}

export function validateBackendUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Enter a FastAPI backend URL (e.g., http://localhost:8000).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: trimmed,
        error: 'URL must start with http:// or https://',
      };
    }
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return {
      valid: true,
      normalized: `${parsed.protocol}//${parsed.host}${cleanPath}`,
    };
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Invalid URL format. Example: http://localhost:8000',
    };
  }
}

export function buildInitialTracks(runway: RunwayId): ActiveTrack[] {
  const heading = runway === 'RWY 27L' ? 271 : 91;
  return [
    {
      id: 'AC-04',
      callsign: 'UAL412',
      aircraftType: 'B737-800',
      objectClass: 'aircraft',
      operation: 'Landing',
      phase: 'Rollout',
      x: 50.2,
      y: 48,
      w: 11,
      h: 7.5,
      headingDeg: heading,
      speedKt: 112,
      confidence: 0.96,
      rotSec: 21.4,
      inRoi: true,
      tdzCrossed: true,
      progress: 0.44,
      durationSec: 20,
      touchdownQuality: 'Smooth',
      lateralOffset: 0.2,
    },
    {
      id: 'AC-07',
      callsign: 'DAL889',
      aircraftType: 'A321neo',
      objectClass: 'aircraft',
      operation: 'Landing',
      phase: 'Final Approach',
      x: 49.8,
      y: 12,
      w: 5.5,
      h: 3.8,
      headingDeg: heading,
      speedKt: 142,
      confidence: 0.92,
      rotSec: 0,
      inRoi: false,
      tdzCrossed: false,
      progress: 0.08,
      durationSec: 22,
      touchdownQuality: 'Firm',
      lateralOffset: -0.3,
    },
    {
      id: 'GV-02',
      callsign: 'OPS-2',
      aircraftType: 'Airside Patrol',
      objectClass: 'vehicle',
      operation: 'Ground',
      phase: 'Vacating',
      x: 78,
      y: 66,
      w: 4.5,
      h: 3.2,
      headingDeg: (heading + 90) % 360,
      speedKt: 18,
      confidence: 0.89,
      rotSec: 0,
      inRoi: false,
      tdzCrossed: false,
      progress: 0.3,
      durationSec: 18,
      lateralOffset: 0,
    },
  ];
}

export function createInitialSimulationState(runway: RunwayId, nowDate: Date): SimulationState {
  const t = formatUtcTime(nowDate);
  const events: LiveEvent[] = [
    {
      id: 'evt-init-1',
      timestampUtc: t,
      trackId: 'AC-04',
      message: `AC-04 crossed TDZ · ${runway}`,
      runway,
      severity: 'info',
    },
    {
      id: 'evt-init-2',
      timestampUtc: t,
      trackId: 'GV-02',
      message: `Ground vehicle holding short Taxiway A5 · ${runway}`,
      runway,
      severity: 'success',
    },
    {
      id: 'evt-init-3',
      timestampUtc: t,
      trackId: 'AC-01',
      message: `AC-01 vacated via A4 · ROT 46.2s`,
      runway,
      severity: 'success',
    },
  ];

  return {
    runway,
    tracks: buildInitialTracks(runway),
    events,
    recentCompletions: [],
    movementsToday: 184,
    lastRotSec: 46.2,
    latencyMs: 24.6,
    fps: 29.8,
    cycleCount: 1,
    elapsedSec: 0,
  };
}

function getTouchdownQuality(seed: number): TouchdownQuality {
  const r = seed % 5;
  if (r === 0) return 'Firm';
  if (r === 3) return 'Long';
  return 'Smooth';
}

/**
 * Pure simulation step: advances aircraft positions, computes perspective scale,
 * ticks ROT counters when inside ROI, emits live ticker events, and spawns new cycles.
 */
export function stepSimulation(
  state: SimulationState,
  dtSeconds: number,
  nowDate: Date
): SimulationState {
  const dt = Math.max(0, Math.min(dtSeconds, 0.5));
  const headingBase = state.runway === 'RWY 27L' ? 271 : 91;
  const horizonY = state.runway === 'RWY 27L' ? 18 : 23;
  const timeUtc = formatUtcTime(nowDate);
  const newEvents: LiveEvent[] = [];
  const newCompletions: FlightRecord[] = [];
  let nextCycle = state.cycleCount;
  let movementsToday = state.movementsToday;
  let lastRotSec = state.lastRotSec;

  const updatedTracks = state.tracks.map((track): ActiveTrack => {
    const nextProgress = track.progress + dt / track.durationSec;

    if (track.objectClass === 'vehicle') {
      const wrapped = nextProgress >= 1 ? nextProgress - 1 : nextProgress;
      // Periodically trigger a hold-short proximity caution
      const isIncursionPhase = state.cycleCount % 3 === 0 && wrapped > 0.42 && wrapped < 0.62;
      const vx = isIncursionPhase
        ? 72 - Math.sin(((wrapped - 0.42) / 0.2) * Math.PI) * 19
        : 79 + Math.sin(wrapped * Math.PI * 2) * 5;
      const vy = 67 + Math.cos(wrapped * Math.PI * 2) * 4;

      if (isIncursionPhase && !track.incursionAlert) {
        newEvents.push({
          id: `evt-inc-${state.cycleCount}-${Math.round(nowDate.getTime())}`,
          timestampUtc: timeUtc,
          trackId: track.id,
          message: `HOLD-SHORT BREACH: ${track.id} near ${state.runway} edge`,
          runway: state.runway,
          severity: 'critical',
        });
      } else if (!isIncursionPhase && track.incursionAlert) {
        newEvents.push({
          id: `evt-clr-${state.cycleCount}-${Math.round(nowDate.getTime())}`,
          timestampUtc: timeUtc,
          trackId: track.id,
          message: `Ground Vehicle ${track.id} cleared Sector B`,
          runway: state.runway,
          severity: 'success',
        });
      }

      return {
        ...track,
        progress: wrapped,
        x: vx,
        y: vy,
        w: 4.6,
        h: 3.1,
        inRoi: isIncursionPhase,
        incursionAlert: isIncursionPhase,
        phase: isIncursionPhase ? 'Incursion' : 'Vacating',
        speedKt: isIncursionPhase ? 12 : 19,
        rotSec: isIncursionPhase ? track.rotSec + dt : 0,
      };
    }

    // Aircraft completed cycle -> record flight archive & respawn
    if (nextProgress >= 1) {
      nextCycle += 1;
      const finalRot = Number(Math.max(34.2, Math.min(68.4, track.rotSec + 22.5)).toFixed(1));
      lastRotSec = finalRot;
      movementsToday += 1;

      const op = track.operation === 'Takeoff' ? 'Takeoff' : 'Landing';
      const quality: TouchdownQuality =
        op === 'Landing' ? (track.touchdownQuality ?? getTouchdownQuality(nextCycle)) : 'N/A';

      newEvents.push({
        id: `evt-exit-${nextCycle}-${track.id}`,
        timestampUtc: timeUtc,
        trackId: track.id,
        message:
          op === 'Landing'
            ? `${track.id} (${track.callsign}) vacated via A5 · ROT ${finalRot.toFixed(1)}s`
            : `${track.id} (${track.callsign}) airborne · Climb out ${state.runway}`,
        runway: state.runway,
        severity: 'success',
      });

      newCompletions.push({
        id: `flt-live-${nextCycle}-${track.id}`,
        timestampUtc: timeUtc,
        trackId: track.id,
        callsign: track.callsign,
        aircraftType: track.aircraftType,
        runway: state.runway,
        operation: op,
        touchdownQuality: quality,
        rotSec: finalRot,
        status: quality === 'Long' ? 'Flagged' : 'Cleared',
        maxSpeedKt: op === 'Landing' ? 142 : 164,
        tdzOffsetM: quality === 'Long' ? 685 : quality === 'Firm' ? 290 : 410,
        exitTaxiway: op === 'Landing' ? 'A5' : 'Climb',
        confidence: track.confidence,
        snapshotVariant: state.runway === 'RWY 09R' ? 'night' : 'day',
        bboxSnapshot: { x: 46, y: 42, w: 12, h: 8 },
        timeline: [
          {
            timeUtc,
            label: op === 'Landing' ? 'TDZ crossed' : 'Line up & wait',
            detail: `${state.runway} centerline lock at ${(track.confidence * 100).toFixed(0)}% conf`,
            severity: 'normal',
          },
          {
            timeUtc,
            label: op === 'Landing' ? `Touchdown (${quality})` : 'Takeoff roll',
            detail: `${op === 'Landing' ? 'Deceleration normal' : 'V1/VR achieved'}`,
            severity: quality === 'Long' ? 'caution' : 'normal',
          },
          {
            timeUtc,
            label: op === 'Landing' ? 'Runway vacated' : 'Positive climb',
            detail: `ROT ${finalRot.toFixed(1)}s recorded`,
            severity: 'normal',
          },
        ],
      });

      const nextFlight = CALLSIGNS[nextCycle % CALLSIGNS.length];
      const nextOp: 'Landing' | 'Takeoff' = nextCycle % 4 === 0 ? 'Takeoff' : 'Landing';
      const nextId = `AC-${String((nextCycle % 19) + 1).padStart(2, '0')}`;

      return {
        ...track,
        id: nextId,
        callsign: nextFlight.callsign,
        aircraftType: nextFlight.type,
        operation: nextOp,
        phase: nextOp === 'Landing' ? 'Final Approach' : 'Line Up',
        progress: 0.02,
        rotSec: 0,
        inRoi: nextOp === 'Takeoff',
        tdzCrossed: false,
        x: 50,
        y: nextOp === 'Landing' ? horizonY - 8 : 84,
        w: nextOp === 'Landing' ? 4.2 : 16,
        h: nextOp === 'Landing' ? 2.8 : 10,
        speedKt: nextOp === 'Landing' ? 148 : 8,
        confidence: 0.91 + ((nextCycle % 7) * 0.01),
        touchdownQuality: getTouchdownQuality(nextCycle),
      };
    }

    // Position computation along runway axis
    let x = 50 + track.lateralOffset;
    let y = 50;
    let phase: ActiveTrack['phase'] = track.phase;
    let speedKt = track.speedKt;
    let inRoi = false;
    let tdzCrossed = track.tdzCrossed;

    if (track.operation === 'Landing') {
      // Moves from far sky/approach down toward near threshold and exits right onto Taxiway A5
      if (nextProgress < 0.28) {
        phase = 'Final Approach';
        const p = nextProgress / 0.28;
        y = (horizonY - 9) + p * 18;
        x = 49.8 + Math.sin(p * Math.PI) * 0.6;
        speedKt = Math.round(148 - p * 14);
        inRoi = false;
      } else if (nextProgress < 0.42) {
        phase = 'Touchdown';
        const p = (nextProgress - 0.28) / 0.14;
        y = horizonY + 9 + p * 19;
        x = 50.1;
        speedKt = Math.round(134 - p * 22);
        inRoi = true;
        if (!tdzCrossed) {
          tdzCrossed = true;
          newEvents.push({
            id: `evt-tdz-${state.cycleCount}-${track.id}-${Math.round(nowDate.getTime())}`,
            timestampUtc: timeUtc,
            trackId: track.id,
            message: `${track.id} crossed TDZ · ${state.runway}`,
            runway: state.runway,
            severity: 'info',
          });
        }
      } else if (nextProgress < 0.78) {
        phase = 'Rollout';
        const p = (nextProgress - 0.42) / 0.36;
        y = horizonY + 28 + p * 36;
        x = 50.1 + p * 1.4;
        speedKt = Math.round(112 - p * 74);
        inRoi = true;
      } else {
        phase = 'Vacating';
        const p = (nextProgress - 0.78) / 0.22;
        y = horizonY + 64 + p * 4;
        x = 51.5 + p * 23;
        speedKt = Math.round(38 - p * 18);
        inRoi = p < 0.45;
      }
    } else {
      // Takeoff: near threshold -> accelerating up centerline -> lifting off above horizon
      if (nextProgress < 0.2) {
        phase = 'Line Up';
        const p = nextProgress / 0.2;
        y = 82 - p * 6;
        x = 50;
        speedKt = Math.round(6 + p * 28);
        inRoi = true;
      } else if (nextProgress < 0.72) {
        phase = 'Takeoff Roll';
        const p = (nextProgress - 0.2) / 0.52;
        y = 76 - p * 46;
        x = 50;
        speedKt = Math.round(34 + p * 126);
        inRoi = true;
      } else {
        phase = 'Rotation';
        const p = (nextProgress - 0.72) / 0.28;
        y = 30 - p * 24;
        x = 50 - p * 2;
        speedKt = Math.round(160 + p * 22);
        inRoi = p < 0.3;
      }
    }

    const scale = computePerspectiveScale(Math.max(y, horizonY), horizonY);
    const rotSec = inRoi ? Number((track.rotSec + dt * 2.1).toFixed(1)) : track.rotSec;

    return {
      ...track,
      progress: nextProgress,
      x,
      y,
      w: Number((15.5 * scale).toFixed(2)),
      h: Number((9.2 * scale).toFixed(2)),
      headingDeg: phase === 'Vacating' ? (headingBase + 52) % 360 : headingBase,
      speedKt,
      phase,
      inRoi,
      tdzCrossed,
      rotSec,
    };
  });

  const elapsedSec = state.elapsedSec + dt;
  const jitter = Math.sin(elapsedSec * 1.3) * 1.8 + Math.cos(elapsedSec * 2.7) * 0.9;
  const latencyMs = Number(Math.max(18.2, Math.min(34.5, 24.4 + jitter)).toFixed(1));
  const fps = Number(Math.max(26.4, Math.min(30.0, 29.4 + Math.cos(elapsedSec * 0.9) * 0.5)).toFixed(1));

  return {
    ...state,
    tracks: updatedTracks,
    events: [...newEvents, ...state.events].slice(0, 24),
    recentCompletions: newCompletions,
    movementsToday,
    lastRotSec,
    latencyMs,
    fps,
    cycleCount: nextCycle,
    elapsedSec,
  };
}
