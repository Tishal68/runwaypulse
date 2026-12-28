import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNMS,
  computeIoU,
  createEmptyTrackerState,
  detectMotionBlobsFromFrames,
  flightsToCsv,
  matchDetectionsToTracks,
  mergeNearbyMotionBoxes,
  parseSvgPolygonToPercent,
  pointInPolygon,
} from './cvTracker';

const ROI = parseSvgPolygonToPercent('0,400 925,388 942,410 802,482 0,470', 1000, 562.5);

test('computeIoU returns 1 for identical boxes and 0 for disjoint boxes', () => {
  const a = { x: 10, y: 20, w: 20, h: 15 };
  const b = { x: 50, y: 60, w: 10, h: 10 };
  assert.equal(computeIoU(a, a), 1);
  assert.equal(computeIoU(a, b), 0);
});

test('applyNMS eliminates duplicate overlapping airplane boxes (prevents fake dual-plane incursion)', () => {
  const dets = [
    {
      label: 'airplane',
      objectClass: 'aircraft' as const,
      confidence: 0.91,
      box: { x: 35, y: 55, w: 30, h: 25 },
    },
    {
      label: 'airplane',
      objectClass: 'aircraft' as const,
      confidence: 0.72,
      box: { x: 38, y: 57, w: 26, h: 22 }, // overlapping same plane
    },
    {
      label: 'airplane',
      objectClass: 'aircraft' as const,
      confidence: 0.65,
      box: { x: 40, y: 60, w: 10, h: 10 }, // nested inside main airframe
    },
  ];

  const kept = applyNMS(dets, 0.42);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].confidence, 0.91);
});

test('mergeNearbyMotionBoxes merges split fuselage and wing blobs into one aircraft', () => {
  const blobs = [
    {
      label: 'motion',
      objectClass: 'motion' as const,
      confidence: 0.6,
      box: { x: 40, y: 60, w: 10, h: 10 },
    },
    {
      label: 'motion',
      objectClass: 'motion' as const,
      confidence: 0.58,
      box: { x: 52, y: 61, w: 9, h: 9 },
    },
  ];
  const merged = mergeNearbyMotionBoxes(blobs, 3.5);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].objectClass, 'aircraft');
});

test('pointInPolygon accurately tests normalized runway ROI points', () => {
  assert.equal(pointInPolygon(50, 78, ROI), true);
  assert.equal(pointInPolygon(50, 20, ROI), false);
});

test('single aircraft or exhaust motion blob NEVER triggers false incursion', () => {
  let state = createEmptyTrackerState();
  for (let i = 0; i < 5; i++) {
    const res = matchDetectionsToTracks(
      state,
      [
        {
          label: 'airplane',
          objectClass: 'aircraft',
          confidence: 0.9,
          box: { x: 35, y: 55, w: 30, h: 25 },
        },
        {
          label: 'motion',
          objectClass: 'motion',
          confidence: 0.55,
          box: { x: 25, y: 74, w: 5, h: 4 }, // exhaust smoke / dust blob
        },
      ],
      0.5,
      'RWY 27L',
      ROI,
      62,
      `10:00:0${i}`,
      271,
      { nmsIouThreshold: 0.42, incursionConfirmFrames: 3 }
    );
    state = res.tracker;
    assert.equal(res.risk.level, 'CLEAR');
    assert.equal(res.newIncursionTriggered, false);
  }
});

test('wildlife near runway triggers CAUTION advisory, never ground incursion', () => {
  let state = createEmptyTrackerState();
  const res = matchDetectionsToTracks(
    state,
    [
      {
        label: 'bird',
        objectClass: 'wildlife',
        confidence: 0.78,
        box: { x: 20, y: 65, w: 6, h: 5 },
      },
    ],
    0.5,
    'RWY 27L',
    ROI,
    62,
    '10:00:00',
    271
  );
  state = res.tracker;
  assert.equal(res.risk.level, 'CAUTION');
  assert.equal(res.newIncursionTriggered, false);
});

test('airborne departing jet does NOT cause conflict with ground aircraft on runway', () => {
  let state = createEmptyTrackerState();
  for (let i = 0; i < 4; i++) {
    const res = matchDetectionsToTracks(
      state,
      [
        {
          label: 'airplane',
          objectClass: 'aircraft',
          confidence: 0.91,
          box: { x: 35, y: 56, w: 30, h: 24 }, // holding on runway
        },
        {
          label: 'airplane',
          objectClass: 'aircraft',
          confidence: 0.85,
          box: { x: 82, y: 18, w: 8, h: 6 }, // high in sky (airborne climb)
        },
      ],
      0.5,
      'RWY 27L',
      ROI,
      62,
      `10:00:5${i}`,
      271
    );
    state = res.tracker;
    assert.equal(res.risk.level, 'CLEAR');
    assert.equal(res.risk.airborneAircraftCount, 1);
    assert.equal(res.risk.surfaceAircraftCount, 1);
  }
});

test('debounced INCURSION fires ONLY after confirmFrames consecutive conflict frames', () => {
  let state = createEmptyTrackerState();
  const twoSurfaceJets = [
    {
      label: 'airplane',
      objectClass: 'aircraft' as const,
      confidence: 0.88,
      box: { x: 28, y: 56, w: 24, h: 23 },
    },
    {
      label: 'airplane',
      objectClass: 'aircraft' as const,
      confidence: 0.84,
      box: { x: 64, y: 63, w: 16, h: 16 },
    },
  ];

  // Frame 1: Verifying (CAUTION, not confirmed yet)
  const r1 = matchDetectionsToTracks(state, twoSurfaceJets, 0.4, 'RWY 27L', ROI, 62, '10:00:35', 271, {
    nmsIouThreshold: 0.42,
    incursionConfirmFrames: 3,
  });
  assert.equal(r1.risk.level, 'CAUTION');
  assert.equal(r1.newIncursionTriggered, false);
  state = r1.tracker;

  // Frame 2: Still verifying
  const r2 = matchDetectionsToTracks(state, twoSurfaceJets, 0.4, 'RWY 27L', ROI, 62, '10:00:36', 271, {
    nmsIouThreshold: 0.42,
    incursionConfirmFrames: 3,
  });
  assert.equal(r2.risk.level, 'CAUTION');
  assert.equal(r2.newIncursionTriggered, false);
  state = r2.tracker;

  // Frame 3: CONFIRMED INCURSION!
  const r3 = matchDetectionsToTracks(state, twoSurfaceJets, 0.4, 'RWY 27L', ROI, 62, '10:00:37', 271, {
    nmsIouThreshold: 0.42,
    incursionConfirmFrames: 3,
  });
  assert.equal(r3.risk.level, 'INCURSION');
  assert.equal(r3.newIncursionTriggered, true);
  assert.ok(r3.events.some((e) => e.severity === 'critical'));
});

test('detectMotionBlobsFromFrames detects a large moving aircraft blob', () => {
  const w = 160;
  const h = 90;
  const bg = new Float32Array(w * h).fill(100);
  const cur = new Uint8Array(w * h).fill(100);

  for (let y = 38; y < 60; y++) {
    for (let x = 45; x < 92; x++) {
      cur[y * w + x] = 220;
    }
  }

  const detections = detectMotionBlobsFromFrames(cur, bg, w, h, 24, 5);
  assert.ok(detections.length >= 1);
  assert.equal(detections[0].objectClass, 'aircraft');
});

test('flightsToCsv generates escaped header and rows', () => {
  const csv = flightsToCsv([
    {
      id: '1',
      timestampUtc: '09:42:18',
      trackId: 'AC-01',
      callsign: 'BAW178',
      aircraftType: 'B777-300ER',
      runway: 'RWY 27L',
      operation: 'Landing',
      touchdownQuality: 'Smooth',
      rotSec: 46.2,
      status: 'Cleared',
      maxSpeedKt: 146,
      tdzOffsetM: 392,
      exitTaxiway: 'A5',
      confidence: 0.97,
      snapshotVariant: 'day',
      bboxSnapshot: { x: 40, y: 40, w: 12, h: 8 },
      timeline: [],
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('ROT (sec)'));
  assert.ok(lines[1].includes('AC-01,BAW178'));
});
