import type {
  ActiveTrack,
  DetectorSettings,
  FlightRecord,
  LiveEvent,
  ObjectClass,
  RiskAssessment,
  RiskLevel,
  RunwayId,
  TrackPhase,
} from '../types/aviation';

export interface NormalizedBox {
  /** Top-left x in 0..100 percent of video width */
  x: number;
  /** Top-left y in 0..100 percent of video height */
  y: number;
  /** Width in 0..100 percent */
  w: number;
  /** Height in 0..100 percent */
  h: number;
}

export interface RawDetection {
  label: string;
  objectClass: ObjectClass;
  confidence: number;
  box: NormalizedBox;
}

export interface TrackedObject {
  id: string;
  label: string;
  objectClass: ObjectClass;
  cx: number;
  cy: number;
  box: NormalizedBox;
  vx: number;
  vy: number;
  headingDeg: number;
  confidence: number;
  phase: TrackPhase;
  inRoi: boolean;
  roiFrames: number;
  isAirborne: boolean;
  tripwireCrossed: boolean;
  rotSec: number;
  ageSec: number;
  missedFrames: number;
  incursionAlert: boolean;
  riskLevel: RiskLevel;
  prevArea: number;
}

export interface TrackerState {
  tracks: TrackedObject[];
  nextAircraftNum: number;
  nextVehicleNum: number;
  nextBirdNum: number;
  /** Consecutive frames where a conflict candidate existed (for debouncing) */
  conflictStreakFrames: number;
  /** Previously emitted risk level to emit alerts only on real state transitions */
  lastRiskLevel: RiskLevel;
}

export interface PolygonPoint {
  x: number; // 0..100
  y: number; // 0..100
}

export const DEFAULT_DETECTOR_SETTINGS: DetectorSettings = {
  confidenceThreshold: 0.32,
  nmsIouThreshold: 0.42,
  incursionConfirmFrames: 3,
  motionDiffThreshold: 28,
  modelBase: 'lite_mobilenet_v2',
  autoCaptureIncursions: true,
};

export function createEmptyTrackerState(): TrackerState {
  return {
    tracks: [],
    nextAircraftNum: 1,
    nextVehicleNum: 1,
    nextBirdNum: 1,
    conflictStreakFrames: 0,
    lastRiskLevel: 'CLEAR',
  };
}

export function parseSvgPolygonToPercent(
  roiPolygon: string,
  viewW = 1000,
  viewH = 562.5
): PolygonPoint[] {
  return roiPolygon
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [xs, ys] = pair.split(',');
      return {
        x: (Number(xs) / viewW) * 100,
        y: (Number(ys) / viewH) * 100,
      };
    })
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

export function pointInPolygon(px: number, py: number, polygon: PolygonPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computeIoU(a: NormalizedBox, b: NormalizedBox): number {
  const ax2 = a.x + a.w;
  const ay2 = a.y + a.h;
  const bx2 = b.x + b.w;
  const by2 = b.y + b.h;

  const ix1 = Math.max(a.x, b.x);
  const iy1 = Math.max(a.y, b.y);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);

  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;

  const areaA = a.w * a.h;
  const areaB = b.w * b.h;
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Class-aware Non-Maximum Suppression to eliminate duplicate overlapping boxes
 * on the same aircraft (which previously caused false dual-aircraft incursions).
 */
export function applyNMS(detections: RawDetection[], iouThreshold = 0.42): RawDetection[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: RawDetection[] = [];

  for (const cand of sorted) {
    const suppressed = kept.some((existing) => {
      // Suppress overlapping detections of the same class, OR heavily overlapping generic motion boxes
      const sameClass = existing.objectClass === cand.objectClass;
      const isMotionDup = cand.objectClass === 'motion' || existing.objectClass === 'motion';
      const iou = computeIoU(existing.box, cand.box);
      if (sameClass && iou >= iouThreshold) return true;
      if (isMotionDup && iou >= 0.3) return true;

      // Also suppress nested containment box (e.g., tail/engine box inside full airplane box)
      const interX1 = Math.max(existing.box.x, cand.box.x);
      const interY1 = Math.max(existing.box.y, cand.box.y);
      const interX2 = Math.min(existing.box.x + existing.box.w, cand.box.x + cand.box.w);
      const interY2 = Math.min(existing.box.y + existing.box.h, cand.box.y + cand.box.h);
      const interArea = Math.max(0, interX2 - interX1) * Math.max(0, interY2 - interY1);
      const candArea = cand.box.w * cand.box.h;
      if (sameClass && candArea > 0 && interArea / candArea >= 0.72) return true;

      return false;
    });

    if (!suppressed) kept.push(cand);
  }

  return kept;
}

/**
 * Merges fragmented motion blobs (e.g. left wingtip + fuselage + right wingtip of one jet)
 * into a single clean bounding box before classification and tracking.
 */
export function mergeNearbyMotionBoxes(
  detections: RawDetection[],
  gapPercent = 3.2
): RawDetection[] {
  const boxes = detections.map((d) => ({ ...d, box: { ...d.box } }));
  let merged = true;

  while (merged) {
    merged = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].box;
        const b = boxes[j].box;
        const closeX = a.x <= b.x + b.w + gapPercent && a.x + a.w + gapPercent >= b.x;
        const closeY = a.y <= b.y + b.h + gapPercent && a.y + a.h + gapPercent >= b.y;
        if (closeX && closeY) {
          const nx = Math.min(a.x, b.x);
          const ny = Math.min(a.y, b.y);
          const nx2 = Math.max(a.x + a.w, b.x + b.w);
          const ny2 = Math.max(a.y + a.h, b.y + b.h);
          const nw = nx2 - nx;
          const nh = ny2 - ny;
          const area = nw * nh;

          // Avoid blindly merging across the entire frame
          if (area <= 1800) {
            boxes[i] = {
              label: area > 85 ? 'airplane' : boxes[i].label,
              objectClass: area > 85 ? 'aircraft' : 'motion',
              confidence: Math.min(0.92, Math.max(boxes[i].confidence, boxes[j].confidence) + 0.04),
              box: { x: nx, y: ny, w: nw, h: nh },
            };
            boxes.splice(j, 1);
            merged = true;
            break;
          }
        }
      }
      if (merged) break;
    }
  }

  return boxes;
}

function boxCenter(box: NormalizedBox): { cx: number; cy: number } {
  return { cx: box.x + box.w / 2, cy: box.y + box.h / 2 };
}

function computeHeadingFromVelocity(vx: number, vy: number, fallbackDeg: number): number {
  const speed = Math.hypot(vx, vy);
  if (speed < 0.25) return fallbackDeg;
  const rad = Math.atan2(vx, -vy);
  const deg = (rad * 180) / Math.PI;
  return Math.round((deg + 360) % 360);
}

/**
 * Determines whether an aircraft track is clearly airborne (above runway plane),
 * preventing departing jets climbing overhead from causing false ground conflicts.
 */
function isTrackAirborne(box: NormalizedBox, vy: number, roiTopY: number): boolean {
  const bottomY = box.y + box.h;
  // Clear vertical margin above runway surface top edge + upward motion
  if (bottomY < roiTopY - 4) return true;
  if (bottomY < roiTopY + 1 && vy < -0.45) return true;
  return false;
}

function classifyPhase(
  objectClass: ObjectClass,
  vx: number,
  vy: number,
  area: number,
  prevArea: number,
  inRoi: boolean,
  isAirborne: boolean,
  riskLevel: RiskLevel
): TrackPhase {
  if (riskLevel === 'INCURSION') return 'Incursion';
  if (objectClass === 'vehicle') {
    return inRoi ? 'Incursion' : 'Vacating';
  }
  if (objectClass === 'wildlife' || objectClass === 'motion') {
    return 'Vacating';
  }
  if (isAirborne) return 'Rotation';
  const speed = Math.hypot(vx, vy);
  if (speed < 0.65) {
    return inRoi ? 'Line Up' : 'Final Approach';
  }
  if (inRoi && (vx > 0.7 || area < prevArea * 0.99)) return 'Takeoff Roll';
  if (!inRoi && speed > 0.7) return 'Vacating';
  return 'Rollout';
}

/**
 * Multi-layer A-SMGCS / RIMCAS Runway Risk Assessment Engine.
 * Eliminates false incursions from:
 *   - Exhaust smoke / dust / tiny pixel motion artifacts (classified as 'motion', ignored)
 *   - Birds near approach (classified as 'wildlife', triggers CAUTION not ground incursion)
 *   - Overlapping duplicate boxes on the same plane (distance guard + NMS)
 *   - Climbing/airborne departing jets (excluded from surface ROI conflict count)
 *   - 1-frame detection flickers (requires `confirmFrames` persistence)
 */
export function assessRunwayRisk(
  tracks: TrackedObject[],
  confirmFrames: number,
  prevConflictStreak: number
): { assessment: RiskAssessment; nextConflictStreak: number } {
  // Only count confirmed, high-enough-confidence tracks inside ROI
  const validTracks = tracks.filter(
    (t) => t.missedFrames === 0 && t.confidence >= 0.28
  );

  const surfaceAircraft = validTracks.filter(
    (t) => t.objectClass === 'aircraft' && t.inRoi && !t.isAirborne
  );
  const airborneAircraft = validTracks.filter(
    (t) => t.objectClass === 'aircraft' && t.isAirborne
  );
  const vehiclesInRoi = validTracks.filter(
    (t) => t.objectClass === 'vehicle' && t.inRoi && t.roiFrames >= 2
  );
  const wildlifeNear = validTracks.filter(
    (t) => t.objectClass === 'wildlife' && (t.inRoi || t.box.y + t.box.h > 45)
  );

  // Measure pairwise separation across DISTINCT surface aircraft (ignore overlapping dupes < 8%)
  let minSeparationPct: number | null = null;
  const distinctConflictIds = new Set<string>();
  let hasDualSurfaceConflict = false;
  let hasLineupCaution = false;

  for (let i = 0; i < surfaceAircraft.length; i++) {
    for (let j = i + 1; j < surfaceAircraft.length; j++) {
      const a = surfaceAircraft[i];
      const b = surfaceAircraft[j];
      const iou = computeIoU(a.box, b.box);
      const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);

      // Ignore probable duplicate detection on the exact same airframe
      if (iou > 0.22 || dist < 10) continue;

      if (minSeparationPct === null || dist < minSeparationPct) {
        minSeparationPct = Number(dist.toFixed(1));
      }

      // If one aircraft is far to the right accelerating away and the second is just holding/entering far left:
      // treat as CAUTION (sequencing separation), otherwise CRITICAL INCURSION!
      const farLeftEntry = Math.min(a.cx, b.cx) < 22 && dist >= 44;
      if (farLeftEntry) {
        hasLineupCaution = true;
      } else {
        hasDualSurfaceConflict = true;
      }
      distinctConflictIds.add(a.id);
      distinctConflictIds.add(b.id);
    }
  }

  for (const v of vehiclesInRoi) {
    distinctConflictIds.add(v.id);
  }

  const rawIncursionCandidate = vehiclesInRoi.length > 0 || hasDualSurfaceConflict;
  const nextConflictStreak = rawIncursionCandidate ? prevConflictStreak + 1 : 0;

  let level: RiskLevel = 'CLEAR';
  let reason =
    surfaceAircraft.length === 1
      ? `Nominal single-aircraft occupancy (${surfaceAircraft[0].id})`
      : airborneAircraft.length > 0
      ? `Airborne departure monitored (${airborneAircraft[0].id})`
      : 'Active runway ROI clear';

  if (rawIncursionCandidate && nextConflictStreak >= confirmFrames) {
    level = 'INCURSION';
    if (vehiclesInRoi.length > 0) {
      reason = `Confirmed ground vehicle inside active runway ROI (${vehiclesInRoi
        .map((v) => v.id)
        .join(', ')})`;
    } else {
      reason = `Confirmed dual-aircraft surface conflict (${Array.from(
        distinctConflictIds
      ).join(', ')}) · sep ${minSeparationPct ?? 0}%`;
    }
  } else if (rawIncursionCandidate) {
    level = 'CAUTION';
    reason = `Verifying potential conflict (${nextConflictStreak}/${confirmFrames} frames)`;
  } else if (hasLineupCaution) {
    level = 'CAUTION';
    reason = `Sequencing alert: entry near threshold while runway occupied (sep ${minSeparationPct ?? 0}%)`;
  } else if (wildlifeNear.length > 0) {
    level = 'CAUTION';
    reason = `Wildlife proximity advisory (${wildlifeNear.length} bird track${wildlifeNear.length > 1 ? 's' : ''})`;
  }

  return {
    nextConflictStreak,
    assessment: {
      level,
      reason,
      minSeparationPct,
      surfaceAircraftCount: surfaceAircraft.length,
      airborneAircraftCount: airborneAircraft.length,
      vehicleCount: vehiclesInRoi.length,
      wildlifeCount: wildlifeNear.length,
      conflictTrackIds: Array.from(distinctConflictIds),
      persistenceFrames: nextConflictStreak,
    },
  };
}

export interface MatchResult {
  tracker: TrackerState;
  events: LiveEvent[];
  completions: FlightRecord[];
  activeTracks: ActiveTrack[];
  risk: RiskAssessment;
  /** True only on the frame transitioning INTO confirmed INCURSION */
  newIncursionTriggered: boolean;
}

export function matchDetectionsToTracks(
  prevTracker: TrackerState,
  rawDetections: RawDetection[],
  dtSec: number,
  runway: RunwayId,
  roiPolygon: PolygonPoint[],
  tripwireXPercent: number,
  nowUtc: string,
  baseHeadingDeg: number,
  settings: Pick<DetectorSettings, 'nmsIouThreshold' | 'incursionConfirmFrames'> = {
    nmsIouThreshold: 0.42,
    incursionConfirmFrames: 3,
  }
): MatchResult {
  const dt = Math.max(0.05, Math.min(dtSec, 2.0));
  const ema = 0.5;
  const maxMissedFrames = 5;
  const roiTopY =
    roiPolygon.length > 0 ? Math.min(...roiPolygon.map((p) => p.y)) : 68;

  // Apply Non-Maximum Suppression BEFORE tracking to kill overlapping duplicates
  const detections = applyNMS(rawDetections, settings.nmsIouThreshold);

  const matchedDetIndices = new Set<number>();
  const matchedTrackIndices = new Set<number>();
  const pairs: Array<{ ti: number; di: number; score: number }> = [];

  for (let ti = 0; ti < prevTracker.tracks.length; ti++) {
    const tr = prevTracker.tracks[ti];
    for (let di = 0; di < detections.length; di++) {
      const det = detections[di];
      const compatible =
        det.objectClass === tr.objectClass ||
        (tr.objectClass === 'aircraft' && det.objectClass === 'motion') ||
        (tr.objectClass === 'motion' && det.objectClass === 'aircraft');
      if (!compatible) continue;

      const iou = computeIoU(tr.box, det.box);
      const { cx, cy } = boxCenter(det.box);
      const dist = Math.hypot(tr.cx - cx, tr.cy - cy);
      if (iou >= 0.14 || dist <= 13) {
        const score = iou * 2.0 + Math.max(0, 1 - dist / 16);
        pairs.push({ ti, di, score });
      }
    }
  }

  pairs.sort((a, b) => b.score - a.score);

  const assignment = new Map<number, number>();
  for (const p of pairs) {
    if (matchedTrackIndices.has(p.ti) || matchedDetIndices.has(p.di)) continue;
    matchedTrackIndices.add(p.ti);
    matchedDetIndices.add(p.di);
    assignment.set(p.ti, p.di);
  }

  const events: LiveEvent[] = [];
  const completions: FlightRecord[] = [];
  const nextTracks: TrackedObject[] = [];
  let nextAircraftNum = prevTracker.nextAircraftNum;
  let nextVehicleNum = prevTracker.nextVehicleNum;
  let nextBirdNum = prevTracker.nextBirdNum;

  prevTracker.tracks.forEach((tr, ti) => {
    const di = assignment.get(ti);
    if (di === undefined) {
      const missed = tr.missedFrames + 1;
      if (missed <= maxMissedFrames) {
        nextTracks.push({
          ...tr,
          missedFrames: missed,
          rotSec: tr.inRoi && !tr.isAirborne ? Number((tr.rotSec + dt).toFixed(1)) : tr.rotSec,
          ageSec: Number((tr.ageSec + dt).toFixed(1)),
        });
      } else if (tr.objectClass === 'aircraft' && tr.rotSec >= 3.0) {
        events.push({
          id: `evt-exit-${tr.id}-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
          timestampUtc: nowUtc,
          trackId: tr.id,
          message: `${tr.id} exited ROI · ROT ${tr.rotSec.toFixed(1)}s`,
          runway,
          severity: 'success',
        });
        completions.push({
          id: `flt-cv-${tr.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestampUtc: nowUtc,
          trackId: tr.id,
          callsign: tr.label.toUpperCase(),
          aircraftType: 'Detected Jet',
          runway,
          operation: tr.isAirborne || tr.phase === 'Takeoff Roll' ? 'Takeoff' : 'Landing',
          touchdownQuality: 'N/A',
          rotSec: tr.rotSec,
          status: tr.incursionAlert ? 'Alert' : 'Cleared',
          maxSpeedKt: Math.round(Math.min(185, Math.max(0, Math.hypot(tr.vx, tr.vy) * 26))),
          tdzOffsetM: 0,
          exitTaxiway: tr.isAirborne ? 'Climb' : 'ROI Exit',
          confidence: tr.confidence,
          snapshotVariant: 'day',
          bboxSnapshot: tr.box,
          timeline: [
            {
              timeUtc: nowUtc,
              label: 'Track completed',
              detail: `${tr.id} monitored for ${tr.ageSec.toFixed(1)}s (ROT ${tr.rotSec.toFixed(1)}s).`,
              severity: tr.incursionAlert ? 'critical' : 'normal',
            },
          ],
        });
      }
      return;
    }

    const det = detections[di];
    const smoothBox: NormalizedBox = {
      x: tr.box.x + (det.box.x - tr.box.x) * ema,
      y: tr.box.y + (det.box.y - tr.box.y) * ema,
      w: tr.box.w + (det.box.w - tr.box.w) * ema,
      h: tr.box.h + (det.box.h - tr.box.h) * ema,
    };
    const { cx, cy } = boxCenter(smoothBox);
    const wheelY = smoothBox.y + smoothBox.h * 0.92;
    const rawVx = (cx - tr.cx) / dt;
    const rawVy = (cy - tr.cy) / dt;
    const vx = tr.vx * 0.55 + rawVx * 0.45;
    const vy = tr.vy * 0.55 + rawVy * 0.45;

    const airborne = det.objectClass === 'aircraft' && isTrackAirborne(smoothBox, vy, roiTopY);
    const inRoi = !airborne && pointInPolygon(cx, wheelY, roiPolygon);
    const roiFrames = inRoi ? tr.roiFrames + 1 : 0;

    const crossedNow =
      !tr.tripwireCrossed &&
      tr.objectClass === 'aircraft' &&
      tr.cx < tripwireXPercent &&
      cx >= tripwireXPercent &&
      inRoi;

    if (crossedNow) {
      events.push({
        id: `evt-tw-${tr.id}-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
        timestampUtc: nowUtc,
        trackId: tr.id,
        message: `${tr.id} crossed departure/TDZ line · ${runway}`,
        runway,
        severity: 'info',
      });
    }

    const enteringRoi = !tr.inRoi && inRoi && tr.objectClass === 'aircraft';
    if (enteringRoi) {
      events.push({
        id: `evt-roi-${tr.id}-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
        timestampUtc: nowUtc,
        trackId: tr.id,
        message: `${tr.id} entered ${runway} ROI`,
        runway,
        severity: 'info',
      });
    }

    // Upgrade generic motion label to aircraft if area grows to jet size
    const nextClass: ObjectClass =
      tr.objectClass === 'aircraft' || det.objectClass === 'aircraft'
        ? 'aircraft'
        : det.objectClass;
    const area = smoothBox.w * smoothBox.h;
    const headingDeg = computeHeadingFromVelocity(vx, vy, baseHeadingDeg);

    nextTracks.push({
      ...tr,
      label: nextClass === 'aircraft' ? 'airplane' : det.label,
      objectClass: nextClass,
      cx,
      cy,
      box: smoothBox,
      vx,
      vy,
      headingDeg,
      confidence: det.confidence,
      inRoi,
      roiFrames,
      isAirborne: airborne,
      tripwireCrossed: tr.tripwireCrossed || crossedNow,
      rotSec: inRoi ? Number((tr.rotSec + dt).toFixed(1)) : tr.rotSec,
      ageSec: Number((tr.ageSec + dt).toFixed(1)),
      missedFrames: 0,
      prevArea: tr.box.w * tr.box.h,
      phase: classifyPhase(nextClass, vx, vy, area, tr.prevArea, inRoi, airborne, 'CLEAR'),
    });
  });

  detections.forEach((det, di) => {
    if (matchedDetIndices.has(di)) return;
    // Skip tiny transient generic motion specks that didn't match an existing aircraft
    if (det.objectClass === 'motion' && det.box.w * det.box.h < 22) return;

    const { cx, cy } = boxCenter(det.box);
    const wheelY = det.box.y + det.box.h * 0.92;
    const airborne = det.objectClass === 'aircraft' && isTrackAirborne(det.box, 0, roiTopY);
    const inRoi = !airborne && pointInPolygon(cx, wheelY, roiPolygon);

    let id: string;
    if (det.objectClass === 'aircraft') {
      id = `AC-${String(nextAircraftNum++).padStart(2, '0')}`;
    } else if (det.objectClass === 'wildlife') {
      id = `BD-${String(nextBirdNum++).padStart(2, '0')}`;
    } else if (det.objectClass === 'vehicle') {
      id = `GV-${String(nextVehicleNum++).padStart(2, '0')}`;
    } else {
      id = `MO-${String(nextVehicleNum++).padStart(2, '0')}`;
    }

    if (det.objectClass === 'aircraft') {
      events.push({
        id: `evt-new-${id}-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
        timestampUtc: nowUtc,
        trackId: id,
        message: `${id} (${det.label}) acquired · ${Math.round(det.confidence * 100)}% conf`,
        runway,
        severity: 'info',
      });
    } else if (det.objectClass === 'wildlife') {
      events.push({
        id: `evt-bd-${id}-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
        timestampUtc: nowUtc,
        trackId: id,
        message: `Wildlife advisory: ${id} near ${runway}`,
        runway,
        severity: 'warning',
      });
    }

    nextTracks.push({
      id,
      label: det.label,
      objectClass: det.objectClass,
      cx,
      cy,
      box: det.box,
      vx: 0,
      vy: 0,
      headingDeg: baseHeadingDeg,
      confidence: det.confidence,
      phase: airborne ? 'Rotation' : inRoi ? 'Line Up' : 'Vacating',
      inRoi,
      roiFrames: inRoi ? 1 : 0,
      isAirborne: airborne,
      tripwireCrossed: false,
      rotSec: inRoi ? Number(dt.toFixed(1)) : 0,
      ageSec: 0,
      missedFrames: 0,
      incursionAlert: false,
      riskLevel: 'CLEAR',
      prevArea: det.box.w * det.box.h,
    });
  });

  // Evaluate debounced, multi-layer runway risk assessment
  const { assessment, nextConflictStreak } = assessRunwayRisk(
    nextTracks,
    settings.incursionConfirmFrames,
    prevTracker.conflictStreakFrames
  );

  const newIncursionTriggered =
    assessment.level === 'INCURSION' && prevTracker.lastRiskLevel !== 'INCURSION';

  if (newIncursionTriggered) {
    events.push({
      id: `evt-inc-confirm-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
      timestampUtc: nowUtc,
      trackId: assessment.conflictTrackIds[0] ?? 'ROI',
      message: assessment.reason,
      runway,
      severity: 'critical',
    });
  } else if (
    assessment.level === 'CLEAR' &&
    prevTracker.lastRiskLevel === 'INCURSION'
  ) {
    events.push({
      id: `evt-inc-clear-${nowUtc}-${Math.random().toString(36).slice(2, 6)}`,
      timestampUtc: nowUtc,
      trackId: 'ROI',
      message: `${runway} conflict cleared — surface nominal`,
      runway,
      severity: 'success',
    });
  }

  const finalizedTracks = nextTracks.map((tr) => {
    const isConflictTrack = assessment.conflictTrackIds.includes(tr.id);
    const trackRisk: RiskLevel =
      assessment.level === 'INCURSION' && isConflictTrack
        ? 'INCURSION'
        : assessment.level === 'CAUTION' && (isConflictTrack || tr.objectClass === 'wildlife')
        ? 'CAUTION'
        : 'CLEAR';

    return {
      ...tr,
      incursionAlert: trackRisk === 'INCURSION',
      riskLevel: trackRisk,
      phase:
        trackRisk === 'INCURSION'
          ? ('Incursion' as TrackPhase)
          : tr.isAirborne
          ? ('Rotation' as TrackPhase)
          : tr.phase,
    };
  });

  const activeTracks: ActiveTrack[] = finalizedTracks.map((tr) => ({
    id: tr.id,
    callsign: tr.label.toUpperCase(),
    aircraftType:
      tr.objectClass === 'aircraft'
        ? 'Detected Aircraft'
        : tr.objectClass === 'wildlife'
        ? 'Bird / Flock'
        : tr.label,
    objectClass: tr.objectClass,
    operation:
      tr.isAirborne || tr.phase === 'Takeoff Roll' || tr.phase === 'Line Up'
        ? 'Takeoff'
        : tr.objectClass === 'vehicle'
        ? 'Ground'
        : 'Landing',
    phase: tr.phase,
    x: tr.box.x,
    y: tr.box.y,
    w: tr.box.w,
    h: tr.box.h,
    headingDeg: tr.headingDeg,
    speedKt: Math.round(Math.min(185, Math.hypot(tr.vx, tr.vy) * 26)),
    confidence: tr.confidence,
    rotSec: tr.rotSec,
    inRoi: tr.inRoi,
    tdzCrossed: tr.tripwireCrossed,
    progress: 0,
    durationSec: 0,
    incursionAlert: tr.incursionAlert,
    lateralOffset: 0,
    vx: tr.vx,
    vy: tr.vy,
    roiFrames: tr.roiFrames,
    isAirborne: tr.isAirborne,
    riskLevel: tr.riskLevel,
  }));

  return {
    tracker: {
      tracks: finalizedTracks,
      nextAircraftNum,
      nextVehicleNum,
      nextBirdNum,
      conflictStreakFrames: nextConflictStreak,
      lastRiskLevel: assessment.level,
    },
    events,
    completions,
    activeTracks,
    risk: assessment,
    newIncursionTriggered,
  };
}

/**
 * Pixel-differencing motion blob detector with morphological blob merging and
 * safe classification: small/ambiguous blobs are tagged 'motion' (NEVER false 'vehicle' incursion).
 */
export function detectMotionBlobsFromFrames(
  currentGray: Uint8Array,
  backgroundGray: Float32Array,
  width: number,
  height: number,
  diffThreshold = 28,
  minAreaCells = 6
): RawDetection[] {
  const cellSize = 8;
  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  const activeGrid = new Uint8Array(cols * rows);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const gr = Math.floor(y / cellSize) * cols;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const diff = Math.abs(currentGray[idx] - backgroundGray[idx]);
      backgroundGray[idx] = backgroundGray[idx] * 0.96 + currentGray[idx] * 0.04;
      if (diff > diffThreshold) {
        activeGrid[gr + Math.floor(x / cellSize)] = Math.min(
          255,
          activeGrid[gr + Math.floor(x / cellSize)] + 1
        );
      }
    }
  }

  const visited = new Uint8Array(cols * rows);
  const raw: RawDetection[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const start = r * cols + c;
      if (visited[start] || activeGrid[start] < 10) continue;

      const queue = [start];
      visited[start] = 1;
      let minC = c;
      let maxC = c;
      let minR = r;
      let maxR = r;
      let cellCount = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cr = Math.floor(cur / cols);
        const cc = cur % cols;
        cellCount++;
        if (cc < minC) minC = cc;
        if (cc > maxC) maxC = cc;
        if (cr < minR) minR = cr;
        if (cr > maxR) maxR = cr;

        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = cr + dr;
            const nc = cc + dc;
            if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
            const nIdx = nr * cols + nc;
            if (!visited[nIdx] && activeGrid[nIdx] >= 6) {
              visited[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }
      }

      if (cellCount >= minAreaCells) {
        const x = (minC * cellSize * 100) / width;
        const y = (minR * cellSize * 100) / height;
        const w = (Math.min(width, (maxC + 1) * cellSize) * 100) / width - x;
        const h = (Math.min(height, (maxR + 1) * cellSize) * 100) / height - y;
        const area = w * h;
        const aspect = w / Math.max(h, 0.1);

        // Ignore huge frame flashes or ultra-thin horizontal heat-shimmer strips
        if (area < 2800 && w >= 4.0 && h >= 3.2 && aspect <= 6.5) {
          raw.push({
            label: area > 85 ? 'airplane' : 'motion',
            objectClass: area > 85 ? 'aircraft' : 'motion',
            confidence: Math.min(0.9, 0.5 + cellCount * 0.012),
            box: { x, y, w, h },
          });
        }
      }
    }
  }

  return applyNMS(mergeNearbyMotionBoxes(raw, 3.5), 0.4).slice(0, 6);
}

/**
 * Serializes FlightRecord rows into downloadable RFC-4180 CSV text
 * with CWE-1236 spreadsheet formula neutralization.
 */
export function flightsToCsv(flights: FlightRecord[]): string {
  const header = [
    'UTC Timestamp',
    'Track ID',
    'Callsign',
    'Aircraft Type',
    'Runway',
    'Operation',
    'Touchdown Quality',
    'ROT (sec)',
    'Max Speed (kt)',
    'Exit Taxiway',
    'Confidence',
    'Status',
    'Source',
    'Calibrated',
  ];

  const esc = (v: string | number) => {
    const raw = String(v ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(neutralized)
      ? `"${neutralized.replace(/"/g, '""')}"`
      : neutralized;
  };

  const rows = flights.map((f) =>
    [
      f.timestampUtc,
      f.trackId,
      f.callsign,
      f.aircraftType,
      f.runway,
      f.operation,
      f.touchdownQuality,
      f.rotSec.toFixed(1),
      f.maxSpeedKt,
      f.exitTaxiway,
      `${Math.round(f.confidence * 100)}%`,
      f.status,
      f.source ?? 'demo',
      f.calibrated === false ? 'NO (EST.)' : 'YES',
    ]
      .map(esc)
      .join(',')
  );

  return [header.join(','), ...rows].join('\n');
}
