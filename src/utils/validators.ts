import type {
  ActiveTrack,
  AlertAuditEntry,
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  BackendTelemetryPayload,
  CalibrationPoint,
  DataSource,
  DetectorSettings,
  FlightOperation,
  FlightRecord,
  FlightStatus,
  HazardAlert,
  LiveEvent,
  ObjectClass,
  RiskAssessment,
  RiskLevel,
  RunwayCalibration,
  RunwayId,
  TickerSeverity,
  TimelineEvent,
  TouchdownQuality,
  TrackPhase,
} from '../types/aviation';

export const VIEWBOX_W = 1000;
export const VIEWBOX_H = 562.5;
export const MAX_BACKEND_URL_LENGTH = 2048;

const DEFAULT_DETECTOR: DetectorSettings = {
  confidenceThreshold: 0.32,
  nmsIouThreshold: 0.42,
  incursionConfirmFrames: 3,
  motionDiffThreshold: 28,
  modelBase: 'lite_mobilenet_v2',
  autoCaptureIncursions: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isRunwayId(value: unknown): value is RunwayId {
  return value === 'RWY 27L' || value === 'RWY 09R';
}

function isDataSource(value: unknown): value is DataSource {
  return value === 'demo' || value === 'local_cv' || value === 'backend';
}

function isObjectClass(value: unknown): value is ObjectClass {
  return (
    value === 'aircraft' ||
    value === 'vehicle' ||
    value === 'person' ||
    value === 'wildlife' ||
    value === 'motion'
  );
}

function isRiskLevel(value: unknown): value is RiskLevel {
  return value === 'CLEAR' || value === 'CAUTION' || value === 'INCURSION';
}

function isTrackPhase(value: unknown): value is TrackPhase {
  return (
    value === 'Final Approach' ||
    value === 'Touchdown' ||
    value === 'Rollout' ||
    value === 'Vacating' ||
    value === 'Line Up' ||
    value === 'Takeoff Roll' ||
    value === 'Rotation' ||
    value === 'Incursion'
  );
}

function isTouchdownQuality(value: unknown): value is TouchdownQuality {
  return value === 'Smooth' || value === 'Firm' || value === 'Long' || value === 'N/A';
}

function isFlightOperation(value: unknown): value is FlightOperation {
  return value === 'Landing' || value === 'Takeoff' || value === 'Incursion';
}

function isFlightStatus(value: unknown): value is FlightStatus {
  return value === 'Cleared' || value === 'Alert' || value === 'Flagged';
}

function isTickerSeverity(value: unknown): value is TickerSeverity {
  return value === 'info' || value === 'success' || value === 'warning' || value === 'critical';
}

function isAlertCategory(value: unknown): value is AlertCategory {
  return value === 'FOD' || value === 'Wildlife' || value === 'Incursion';
}

function isAlertSeverity(value: unknown): value is AlertSeverity {
  return value === 'Low' || value === 'Medium' || value === 'Critical';
}

function isAlertStatus(value: unknown): value is AlertStatus {
  return (
    value === 'Open' ||
    value === 'Acknowledged' ||
    value === 'Dispatched' ||
    value === 'Resolved'
  );
}

/**
 * Safely parses JSON text without throwing. Returns null on syntax errors.
 */
export function safeParseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Hardened backend URL validator:
 * - Only http:// and https:// schemes
 * - Rejects embedded credentials (user:pass@host)
 * - Rejects URLs over 2048 characters
 */
export function validateBackendUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a FastAPI backend URL (e.g., http://localhost:8000).',
    };
  }
  if (trimmed.length > MAX_BACKEND_URL_LENGTH) {
    return {
      valid: false,
      normalized: '',
      error: `URL must be ${MAX_BACKEND_URL_LENGTH} characters or fewer.`,
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: '',
        error: 'URL must start with http:// or https://',
      };
    }
    if (parsed.username || parsed.password) {
      return {
        valid: false,
        normalized: '',
        error: 'URL must not contain embedded credentials.',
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
      normalized: '',
      error: 'Invalid URL format. Example: http://localhost:8000',
    };
  }
}

/**
 * Returns true if the URL uses plaintext HTTP to a non-localhost hostname.
 */
export function isInsecureRemoteHttp(rawUrl: string): boolean {
  const check = validateBackendUrl(rawUrl);
  if (!check.valid) return false;
  try {
    const parsed = new URL(check.normalized);
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      host !== '[::1]' &&
      host !== '::1'
    );
  } catch {
    return false;
  }
}

/**
 * Validates and clamps persisted or user-supplied detector settings.
 */
export function validateDetectorSettings(raw: unknown): DetectorSettings {
  if (!isRecord(raw)) return { ...DEFAULT_DETECTOR };
  return {
    confidenceThreshold: isFiniteNumber(raw.confidenceThreshold)
      ? Number(clamp(raw.confidenceThreshold, 0.15, 0.85).toFixed(2))
      : DEFAULT_DETECTOR.confidenceThreshold,
    nmsIouThreshold: isFiniteNumber(raw.nmsIouThreshold)
      ? Number(clamp(raw.nmsIouThreshold, 0.2, 0.75).toFixed(2))
      : DEFAULT_DETECTOR.nmsIouThreshold,
    incursionConfirmFrames: isFiniteNumber(raw.incursionConfirmFrames)
      ? Math.round(clamp(raw.incursionConfirmFrames, 2, 8))
      : DEFAULT_DETECTOR.incursionConfirmFrames,
    motionDiffThreshold: isFiniteNumber(raw.motionDiffThreshold)
      ? Math.round(clamp(raw.motionDiffThreshold, 18, 55))
      : DEFAULT_DETECTOR.motionDiffThreshold,
    modelBase:
      raw.modelBase === 'mobilenet_v2' || raw.modelBase === 'lite_mobilenet_v2'
        ? raw.modelBase
        : DEFAULT_DETECTOR.modelBase,
    autoCaptureIncursions:
      typeof raw.autoCaptureIncursions === 'boolean'
        ? raw.autoCaptureIncursions
        : DEFAULT_DETECTOR.autoCaptureIncursions,
  };
}

function validateCalibrationPoint(raw: unknown): CalibrationPoint | null {
  if (!isRecord(raw)) return null;
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) return null;
  if (raw.x < 0 || raw.x > VIEWBOX_W || raw.y < 0 || raw.y > VIEWBOX_H) {
    return null;
  }
  return { x: raw.x, y: raw.y };
}

/**
 * Validates runway ROI calibration geometry loaded from localStorage.
 * Returns null if malformed or out of viewBox bounds.
 */
export function validateRunwayCalibration(raw: unknown): RunwayCalibration | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.roiPoints) || raw.roiPoints.length < 3 || raw.roiPoints.length > 24) {
    return null;
  }
  const roiPoints: CalibrationPoint[] = [];
  for (const pt of raw.roiPoints) {
    const validPt = validateCalibrationPoint(pt);
    if (!validPt) return null;
    roiPoints.push(validPt);
  }
  const tdzTop = validateCalibrationPoint(raw.tdzTop);
  const tdzBottom = validateCalibrationPoint(raw.tdzBottom);
  if (!tdzTop || !tdzBottom) return null;
  return { roiPoints, tdzTop, tdzBottom };
}

export function validateActiveTrack(raw: unknown): ActiveTrack | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.callsign) ||
    !isNonEmptyString(raw.aircraftType) ||
    !isObjectClass(raw.objectClass) ||
    !isTrackPhase(raw.phase) ||
    !isFiniteNumber(raw.x) ||
    !isFiniteNumber(raw.y) ||
    !isFiniteNumber(raw.w) ||
    !isFiniteNumber(raw.h)
  ) {
    return null;
  }

  const operation =
    raw.operation === 'Landing' || raw.operation === 'Takeoff' || raw.operation === 'Ground'
      ? raw.operation
      : 'Landing';

  return {
    id: raw.id,
    callsign: raw.callsign,
    aircraftType: raw.aircraftType,
    objectClass: raw.objectClass,
    operation,
    phase: raw.phase,
    x: clamp(raw.x, 0, 100),
    y: clamp(raw.y, 0, 100),
    w: clamp(raw.w, 0, 100),
    h: clamp(raw.h, 0, 100),
    headingDeg: isFiniteNumber(raw.headingDeg) ? clamp(raw.headingDeg, 0, 360) : 0,
    speedKt: isFiniteNumber(raw.speedKt) ? Math.max(0, raw.speedKt) : 0,
    confidence: isFiniteNumber(raw.confidence) ? clamp(raw.confidence, 0, 1) : 0,
    rotSec: isFiniteNumber(raw.rotSec) ? Math.max(0, raw.rotSec) : 0,
    inRoi: Boolean(raw.inRoi),
    tdzCrossed: Boolean(raw.tdzCrossed),
    progress: isFiniteNumber(raw.progress) ? clamp(raw.progress, 0, 1) : 0,
    durationSec: isFiniteNumber(raw.durationSec) && raw.durationSec > 0 ? raw.durationSec : 20,
    touchdownQuality: isTouchdownQuality(raw.touchdownQuality) ? raw.touchdownQuality : undefined,
    incursionAlert: typeof raw.incursionAlert === 'boolean' ? raw.incursionAlert : undefined,
    lateralOffset: isFiniteNumber(raw.lateralOffset) ? raw.lateralOffset : 0,
    vx: isFiniteNumber(raw.vx) ? raw.vx : undefined,
    vy: isFiniteNumber(raw.vy) ? raw.vy : undefined,
    roiFrames: isFiniteNumber(raw.roiFrames) ? Math.max(0, Math.round(raw.roiFrames)) : undefined,
    isAirborne: typeof raw.isAirborne === 'boolean' ? raw.isAirborne : undefined,
    riskLevel: isRiskLevel(raw.riskLevel) ? raw.riskLevel : undefined,
    calibrated: typeof raw.calibrated === 'boolean' ? raw.calibrated : undefined,
  };
}

function validateLiveEvent(raw: unknown): LiveEvent | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.timestampUtc) ||
    !isNonEmptyString(raw.trackId) ||
    !isNonEmptyString(raw.message) ||
    !isRunwayId(raw.runway) ||
    !isTickerSeverity(raw.severity)
  ) {
    return null;
  }
  return {
    id: raw.id,
    timestampUtc: raw.timestampUtc,
    trackId: raw.trackId,
    message: raw.message,
    runway: raw.runway,
    severity: raw.severity,
  };
}

function validateRiskAssessment(raw: unknown): RiskAssessment | null {
  if (!isRecord(raw)) return null;
  if (!isRiskLevel(raw.level) || !isNonEmptyString(raw.reason)) return null;
  return {
    level: raw.level,
    reason: raw.reason,
    minSeparationPct: isFiniteNumber(raw.minSeparationPct) ? Math.max(0, raw.minSeparationPct) : null,
    surfaceAircraftCount: isFiniteNumber(raw.surfaceAircraftCount)
      ? Math.max(0, Math.round(raw.surfaceAircraftCount))
      : 0,
    airborneAircraftCount: isFiniteNumber(raw.airborneAircraftCount)
      ? Math.max(0, Math.round(raw.airborneAircraftCount))
      : 0,
    vehicleCount: isFiniteNumber(raw.vehicleCount) ? Math.max(0, Math.round(raw.vehicleCount)) : 0,
    wildlifeCount: isFiniteNumber(raw.wildlifeCount) ? Math.max(0, Math.round(raw.wildlifeCount)) : 0,
    conflictTrackIds: Array.isArray(raw.conflictTrackIds)
      ? raw.conflictTrackIds.filter((id): id is string => typeof id === 'string')
      : [],
    persistenceFrames: isFiniteNumber(raw.persistenceFrames)
      ? Math.max(0, Math.round(raw.persistenceFrames))
      : 0,
  };
}

/**
 * Validates an incoming WebSocket telemetry payload.
 * Returns null if the message is not a valid object or has zero usable telemetry fields.
 */
export function validateTelemetryPayload(raw: unknown): BackendTelemetryPayload | null {
  if (!isRecord(raw)) return null;
  const payload: BackendTelemetryPayload = {};
  let hasField = false;

  if (isRunwayId(raw.runway)) {
    payload.runway = raw.runway;
    hasField = true;
  }
  if (isFiniteNumber(raw.latencyMs) && raw.latencyMs >= 0) {
    payload.latencyMs = raw.latencyMs;
    hasField = true;
  }
  if (isFiniteNumber(raw.fps) && raw.fps >= 0) {
    payload.fps = raw.fps;
    hasField = true;
  }
  if (isFiniteNumber(raw.movementsToday) && raw.movementsToday >= 0) {
    payload.movementsToday = Math.round(raw.movementsToday);
    hasField = true;
  }
  if (isFiniteNumber(raw.lastRotSec) && raw.lastRotSec >= 0) {
    payload.lastRotSec = raw.lastRotSec;
    hasField = true;
  }
  if (Array.isArray(raw.activeTracks)) {
    payload.activeTracks = raw.activeTracks
      .map(validateActiveTrack)
      .filter((t): t is ActiveTrack => t !== null);
    hasField = true;
  }
  if (raw.event !== undefined) {
    const validEvent = validateLiveEvent(raw.event);
    if (validEvent) {
      payload.event = validEvent;
      hasField = true;
    }
  }
  if (raw.risk !== undefined) {
    const validRisk = validateRiskAssessment(raw.risk);
    if (validRisk) {
      payload.risk = validRisk;
      hasField = true;
    }
  }

  return hasField ? payload : null;
}

function validateTimelineEvent(raw: unknown): TimelineEvent | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.timeUtc) || !isNonEmptyString(raw.label) || typeof raw.detail !== 'string') {
    return null;
  }
  const severity =
    raw.severity === 'normal' || raw.severity === 'caution' || raw.severity === 'critical'
      ? raw.severity
      : 'normal';
  return {
    timeUtc: raw.timeUtc,
    label: raw.label,
    detail: raw.detail,
    severity,
  };
}

export function validateFlightRecord(raw: unknown): FlightRecord | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.timestampUtc) ||
    !isNonEmptyString(raw.trackId) ||
    !isNonEmptyString(raw.callsign) ||
    !isNonEmptyString(raw.aircraftType) ||
    !isRunwayId(raw.runway) ||
    !isFlightOperation(raw.operation) ||
    !isTouchdownQuality(raw.touchdownQuality) ||
    !isFlightStatus(raw.status) ||
    !isFiniteNumber(raw.rotSec)
  ) {
    return null;
  }

  const rawBox = isRecord(raw.bboxSnapshot) ? raw.bboxSnapshot : null;
  const bboxSnapshot =
    rawBox &&
    isFiniteNumber(rawBox.x) &&
    isFiniteNumber(rawBox.y) &&
    isFiniteNumber(rawBox.w) &&
    isFiniteNumber(rawBox.h)
      ? {
          x: clamp(rawBox.x, 0, 100),
          y: clamp(rawBox.y, 0, 100),
          w: clamp(rawBox.w, 0, 100),
          h: clamp(rawBox.h, 0, 100),
        }
      : { x: 20, y: 40, w: 20, h: 15 };

  const snapshotVariant =
    raw.snapshotVariant === 'day' ||
    raw.snapshotVariant === 'night' ||
    raw.snapshotVariant === 'fod' ||
    raw.snapshotVariant === 'wildlife'
      ? raw.snapshotVariant
      : raw.runway === 'RWY 09R'
      ? 'night'
      : 'day';

  const safeDataUrl =
    typeof raw.snapshotDataUrl === 'string' &&
    (raw.snapshotDataUrl.startsWith('data:image/') ||
      raw.snapshotDataUrl.startsWith('https://') ||
      raw.snapshotDataUrl.startsWith('http://'))
      ? raw.snapshotDataUrl
      : undefined;

  return {
    id: raw.id,
    timestampUtc: raw.timestampUtc,
    trackId: raw.trackId,
    callsign: raw.callsign,
    aircraftType: raw.aircraftType,
    runway: raw.runway,
    operation: raw.operation,
    touchdownQuality: raw.touchdownQuality,
    rotSec: Math.max(0, raw.rotSec),
    status: raw.status,
    maxSpeedKt: isFiniteNumber(raw.maxSpeedKt) ? Math.max(0, raw.maxSpeedKt) : 0,
    tdzOffsetM: isFiniteNumber(raw.tdzOffsetM) ? Math.max(0, raw.tdzOffsetM) : 0,
    exitTaxiway: isNonEmptyString(raw.exitTaxiway) ? raw.exitTaxiway : '—',
    confidence: isFiniteNumber(raw.confidence) ? clamp(raw.confidence, 0, 1) : 0,
    snapshotVariant,
    snapshotDataUrl: safeDataUrl,
    bboxSnapshot,
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline
          .map(validateTimelineEvent)
          .filter((step): step is TimelineEvent => step !== null)
      : [],
    source: isDataSource(raw.source) ? raw.source : 'backend',
    calibrated: typeof raw.calibrated === 'boolean' ? raw.calibrated : true,
  };
}

function validateAuditEntry(raw: unknown): AlertAuditEntry | null {
  if (!isRecord(raw)) return null;
  if (!isNonEmptyString(raw.timestampUtc) || !isNonEmptyString(raw.action)) return null;
  return {
    timestampUtc: raw.timestampUtc,
    action: raw.action,
    note: typeof raw.note === 'string' ? raw.note : undefined,
  };
}

export function validateHazardAlert(raw: unknown): HazardAlert | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.timestampUtc) ||
    !isAlertCategory(raw.category) ||
    !isNonEmptyString(raw.title) ||
    typeof raw.description !== 'string' ||
    !isAlertSeverity(raw.severity) ||
    !isAlertStatus(raw.status) ||
    !isNonEmptyString(raw.sector)
  ) {
    return null;
  }

  const safeImageUrl =
    typeof raw.imageUrl === 'string' &&
    (raw.imageUrl.startsWith('data:image/') ||
      raw.imageUrl.startsWith('https://') ||
      raw.imageUrl.startsWith('http://'))
      ? raw.imageUrl
      : undefined;

  return {
    id: raw.id,
    timestampUtc: raw.timestampUtc,
    category: raw.category,
    title: raw.title,
    description: raw.description,
    severity: raw.severity,
    status: raw.status,
    sector: raw.sector,
    coordinates: isNonEmptyString(raw.coordinates) ? raw.coordinates : '—',
    sizeCm: typeof raw.sizeCm === 'string' ? raw.sizeCm : undefined,
    countLabel: typeof raw.countLabel === 'string' ? raw.countLabel : undefined,
    confidence: isFiniteNumber(raw.confidence) ? clamp(raw.confidence, 0, 1) : 0,
    imageUrl: safeImageUrl,
    dispatchedUnit: typeof raw.dispatchedUnit === 'string' ? raw.dispatchedUnit : undefined,
    updatedAtUtc: isNonEmptyString(raw.updatedAtUtc) ? raw.updatedAtUtc : raw.timestampUtc,
    source: isDataSource(raw.source) ? raw.source : 'backend',
    auditTrail: Array.isArray(raw.auditTrail)
      ? raw.auditTrail
          .map(validateAuditEntry)
          .filter((entry): entry is AlertAuditEntry => entry !== null)
      : undefined,
    dedupeKey: typeof raw.dedupeKey === 'string' ? raw.dedupeKey : undefined,
    lastTriggeredMs: isFiniteNumber(raw.lastTriggeredMs) ? raw.lastTriggeredMs : undefined,
  };
}
