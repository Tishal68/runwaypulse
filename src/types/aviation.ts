export type ViewId = 'live' | 'analytics' | 'archive' | 'fod' | 'turnaround' | 'settings';

export type RunwayId = 'RWY 27L' | 'RWY 09R';

export type OperatingMode = 'simulation' | 'backend';

export type DataSource = 'demo' | 'local_cv' | 'backend';

export type MonitoringState =
  | 'MODEL_LOADING'
  | 'BUFFERING'
  | 'LOCAL_CV_LIVE'
  | 'BACKEND_LIVE'
  | 'STALE'
  | 'PAUSED'
  | 'OFFLINE'
  | 'NO_FEED';

export type ConnectionState =
  | 'simulation_live'
  | 'connected'
  | 'connecting'
  | 'offline';

export type TrackPhase =
  | 'Final Approach'
  | 'Touchdown'
  | 'Rollout'
  | 'Vacating'
  | 'Line Up'
  | 'Takeoff Roll'
  | 'Rotation'
  | 'Incursion';

export type ObjectClass = 'aircraft' | 'vehicle' | 'person' | 'wildlife' | 'motion';

export type RiskLevel = 'CLEAR' | 'CAUTION' | 'INCURSION';

export interface RiskAssessment {
  level: RiskLevel;
  reason: string;
  minSeparationPct: number | null;
  surfaceAircraftCount: number;
  airborneAircraftCount: number;
  vehicleCount: number;
  wildlifeCount: number;
  conflictTrackIds: string[];
  /** Number of consecutive detection frames sustaining conflict condition */
  persistenceFrames: number;
}

export interface DetectorSettings {
  confidenceThreshold: number; // 0.15 .. 0.85
  nmsIouThreshold: number; // 0.2 .. 0.75
  incursionConfirmFrames: number; // 2 .. 8
  motionDiffThreshold: number; // 18 .. 55
  modelBase: 'lite_mobilenet_v2' | 'mobilenet_v2';
  autoCaptureIncursions: boolean;
}

export interface VideoTimelineMarker {
  id: string;
  videoTimeSec: number;
  label: string;
  severity: 'info' | 'caution' | 'critical';
}

export interface CalibrationPoint {
  x: number; // 0..1000 viewBox
  y: number; // 0..562.5 viewBox
}

export interface RunwayCalibration {
  roiPoints: CalibrationPoint[];
  tdzTop: CalibrationPoint;
  tdzBottom: CalibrationPoint;
}

export interface VideoSourceMeta {
  name: string;
  width: number;
  height: number;
  durationSec: number;
}

export interface RunwayState {
  runway: RunwayId;
  tracks: ActiveTrack[];
  events: LiveEvent[];
  eventsTruncated: boolean;
  riskAssessment: RiskAssessment;
  lastRotSec: number;
  latencyMs: number;
  fps: number;
  lastUpdatedMs: number | null;
  videoSource: VideoSourceMeta | null;
  videoPaused: boolean;
  videoBuffering: boolean;
}

export interface ActiveTrack {
  id: string; // e.g., AC-04, GV-02
  callsign: string; // e.g., UAL412
  aircraftType: string; // e.g., B737-800
  objectClass: ObjectClass;
  operation: 'Landing' | 'Takeoff' | 'Ground';
  phase: TrackPhase;
  /** Normalized image coordinates (0..100%) */
  x: number;
  y: number;
  /** Normalized bounding box size (0..100%) */
  w: number;
  h: number;
  headingDeg: number;
  speedKt: number;
  confidence: number; // 0..1
  /** Runway occupancy timer in seconds (active when inside ROI) */
  rotSec: number;
  inRoi: boolean;
  tdzCrossed: boolean;
  /** Progress along active scenario curve (0..1) */
  progress: number;
  /** Scenario cycle length in seconds */
  durationSec: number;
  touchdownQuality?: TouchdownQuality;
  incursionAlert?: boolean;
  /** Horizontal offset drift for visual realism */
  lateralOffset: number;
  /** Measured screen-space velocity (% width/sec, % height/sec) */
  vx?: number;
  vy?: number;
  /** Number of consecutive frames this track has been inside ROI */
  roiFrames?: number;
  /** True when classified as airborne/climbing above runway plane */
  isAirborne?: boolean;
  /** Severity state assigned by risk assessment engine */
  riskLevel?: RiskLevel;
  /** False when velocity/speed is an uncalibrated pixel-space estimate */
  calibrated?: boolean;
}

export type TouchdownQuality = 'Smooth' | 'Firm' | 'Long' | 'N/A';

export type FlightOperation = 'Landing' | 'Takeoff' | 'Incursion';

export type FlightFilter = 'All' | FlightOperation;

export type FlightStatus = 'Cleared' | 'Alert' | 'Flagged';

export interface TimelineEvent {
  timeUtc: string;
  label: string;
  detail: string;
  severity: 'normal' | 'caution' | 'critical';
}

export interface FlightRecord {
  id: string;
  timestampUtc: string;
  trackId: string;
  callsign: string;
  aircraftType: string;
  runway: RunwayId;
  operation: FlightOperation;
  touchdownQuality: TouchdownQuality;
  rotSec: number;
  status: FlightStatus;
  maxSpeedKt: number;
  tdzOffsetM: number;
  exitTaxiway: string;
  confidence: number;
  snapshotVariant: 'day' | 'night' | 'fod' | 'wildlife';
  /** Optional real captured frame data URL from live video analysis */
  snapshotDataUrl?: string;
  bboxSnapshot: { x: number; y: number; w: number; h: number };
  timeline: TimelineEvent[];
  /** Provenance of this movement record */
  source?: DataSource;
  /** Whether speed/TDZ values come from calibrated homography/radar */
  calibrated?: boolean;
}

export type TickerSeverity = 'info' | 'success' | 'warning' | 'critical';

export interface LiveEvent {
  id: string;
  timestampUtc: string;
  trackId: string;
  message: string;
  runway: RunwayId;
  severity: TickerSeverity;
}

export type AlertSeverity = 'Low' | 'Medium' | 'Critical';

export type AlertStatus = 'Open' | 'Acknowledged' | 'Dispatched' | 'Resolved';

export type AlertCategory = 'FOD' | 'Wildlife' | 'Incursion';

export interface AlertAuditEntry {
  timestampUtc: string;
  action: string;
  note?: string;
}

export interface HazardAlert {
  id: string;
  timestampUtc: string;
  category: AlertCategory;
  title: string;
  description: string;
  severity: AlertSeverity;
  status: AlertStatus;
  sector: string; // e.g., RWY 27L · Sector B3
  coordinates: string;
  sizeCm?: string;
  countLabel?: string;
  confidence: number;
  imageUrl?: string;
  dispatchedUnit?: string;
  updatedAtUtc: string;
  source?: DataSource;
  auditTrail?: AlertAuditEntry[];
  dedupeKey?: string;
  lastTriggeredMs?: number;
}

export type TurnaroundMilestoneKey =
  | 'chocks_on'
  | 'jetbridge_docked'
  | 'refueling'
  | 'baggage_catering'
  | 'boarding'
  | 'pushback';

export interface TurnaroundMilestone {
  key: TurnaroundMilestoneKey;
  label: string;
  completedAtUtc?: string;
  active?: boolean;
}

export interface TurnaroundAircraft {
  id: string;
  flightNumber: string;
  aircraftType: string;
  gate: string;
  origin: string;
  destination: string;
  arrivedUtc: string;
  tobtRemainingSec: number; // live countdown; negative means delayed
  currentStepIndex: number; // 0..5
  milestones: TurnaroundMilestone[];
  groundHandler: string;
  source?: DataSource;
}

export interface OverlayConfig {
  showRoi: boolean;
  showTdz: boolean;
  showTracks: boolean;
  showVectors: boolean;
}

export interface RunwayGeometry {
  id: RunwayId;
  headingDeg: number;
  dayImage: string;
  nightImage: string;
  /** Runway polygon ROI in normalized SVG viewBox (1000 x 562.5) */
  roiPolygon: string;
  /** Centerline start (far horizon) & end (near threshold) */
  centerline: { x1: number; y1: number; x2: number; y2: number };
  /** TDZ tripwire endpoints (in normalized 1000 x 562.5) */
  tdzLine: { x1: number; y1: number; x2: number; y2: number };
  /** Hold-short incursion line on side taxiway */
  holdShortLine: { x1: number; y1: number; x2: number; y2: number };
  horizonY: number; // percent 0..100
  thresholdY: number; // percent 0..100
  /** Vertical/angled tripwire X coordinate in percent (0..100) */
  tripwireXPercent: number;
}

export interface BackendTelemetryPayload {
  runway?: RunwayId;
  latencyMs?: number;
  fps?: number;
  activeTracks?: ActiveTrack[];
  movementsToday?: number;
  lastRotSec?: number;
  event?: LiveEvent;
  risk?: RiskAssessment;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
  endpoints?: {
    health: boolean;
    flights: boolean;
    alerts: boolean;
  };
}

export interface TelemetrySamplePoint {
  timestampUtc: string;
  runway: RunwayId;
  fps: number;
  latencyMs: number;
  aircraftCount: number;
  vehicleCount: number;
  wildlifeCount: number;
}
