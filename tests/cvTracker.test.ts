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
} from '../src/utils/cvTracker';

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

test('mergeNearbyMotionBoxes merges split motion blobs while staying honestly typed as motion', () => {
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
  assert.equal(merged[0].objectClass, 'motion');
  assert.equal(merged[0].label, 'motion');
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

test('detectMotionBlobsFromFrames detects a large moving blob as honest motion class', () => {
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
  assert.equal(detections[0].objectClass, 'motion');
});

test('bidirectional angled tripwire detects right-to-left landing crossings', () => {
  let state = createEmptyTrackerState();
  const angledWire = { x1: 54, y1: 55, x2: 50, y2: 90 };
  let crossed = false;
  for (let f = 0; f < 10; f++) {
    const res = matchDetectionsToTracks(
      state,
      [{ label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 78 - f * 6, y: 62, w: 12, h: 10 } }],
      0.5,
      'RWY 27L',
      ROI,
      52,
      `12:00:0${f}`,
      271,
      { nmsIouThreshold: 0.42, incursionConfirmFrames: 3 },
      angledWire
    );
    state = res.tracker;
    if (state.tracks[0]?.tripwireCrossed) crossed = true;
  }
  assert.equal(crossed, true);
});

test('left-to-right constant-speed landing rollout is NOT misclassified as Takeoff', () => {
  let state = createEmptyTrackerState();
  let lastRes;
  for (let f = 0; f < 6; f++) {
    lastRes = matchDetectionsToTracks(
      state,
      [{ label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 20 + f * 5, y: 65, w: 14, h: 10 } }],
      0.5,
      'RWY 09R',
      ROI,
      52.5,
      `12:00:0${f}`,
      91
    );
    state = lastRes.tracker;
  }
  assert.equal(state.tracks[0]?.phase, 'Rollout');
  assert.equal(lastRes?.activeTracks[0]?.operation, 'Landing');
});

test('stationary foreground object persists instead of vanishing into background model', () => {
  const w = 160;
  const h = 90;
  const bg = new Float32Array(w * h).fill(100);
  const cur = new Uint8Array(w * h).fill(100);
  for (let y = 40; y < 60; y++) {
    for (let x = 50; x < 90; x++) cur[y * w + x] = 200;
  }
  let detections: ReturnType<typeof detectMotionBlobsFromFrames> = [];
  for (let f = 0; f < 60; f++) {
    detections = detectMotionBlobsFromFrames(cur, bg, w, h, 28, 5);
  }
  assert.ok(detections.length >= 1, 'Stationary object must remain detected after 60 frames');
});

test('ROT does NOT inflate during missed/occluded frames', () => {
  let state = matchDetectionsToTracks(
    createEmptyTrackerState(),
    [{ label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 40, y: 65, w: 12, h: 10 } }],
    0.5,
    'RWY 27L',
    ROI,
    52.5,
    '12:00:00',
    271
  ).tracker;
  const rotBefore = state.tracks[0].rotSec;
  for (let m = 0; m < 4; m++) {
    state = matchDetectionsToTracks(state, [], 1.0, 'RWY 27L', ROI, 52.5, `12:00:0${m + 1}`, 271).tracker;
  }
  assert.equal(state.tracks[0].rotSec, rotBefore);
});

test('vehicle, motion, and person ID counters remain isolated', () => {
  const res = matchDetectionsToTracks(
    createEmptyTrackerState(),
    [
      { label: 'truck', objectClass: 'vehicle', confidence: 0.85, box: { x: 20, y: 65, w: 8, h: 6 } },
      { label: 'motion', objectClass: 'motion', confidence: 0.6, box: { x: 50, y: 65, w: 6, h: 5 } },
      { label: 'person', objectClass: 'person', confidence: 0.85, box: { x: 65, y: 65, w: 3, h: 5 } },
      { label: 'car', objectClass: 'vehicle', confidence: 0.85, box: { x: 80, y: 65, w: 8, h: 6 } },
    ],
    0.5,
    'RWY 27L',
    ROI,
    52.5,
    '12:00:00',
    271
  );
  const ids = res.tracker.tracks.map((t) => t.id).sort();
  assert.deepEqual(ids, ['GV-01', 'GV-02', 'MO-01', 'PR-01']);
});

test('person inside ROI triggers Unauthorized personnel INCURSION, not vehicle', () => {
  let state = createEmptyTrackerState();
  let lastRes;
  for (let f = 0; f < 4; f++) {
    lastRes = matchDetectionsToTracks(
      state,
      [{ label: 'person', objectClass: 'person', confidence: 0.85, box: { x: 45, y: 72, w: 3, h: 8 } }],
      0.35,
      'RWY 27L',
      ROI,
      52.5,
      `12:00:0${f}`,
      271
    );
    state = lastRes.tracker;
  }
  assert.equal(lastRes?.risk.level, 'INCURSION');
  assert.ok(lastRes?.risk.reason.includes('Unauthorized personnel'));
});

test('velocity-predicted matching avoids swapping IDs on crossing aircraft', () => {
  let state = createEmptyTrackerState();
  // Frame 1: AC-01 at left moving right, AC-02 at right moving left
  state = matchDetectionsToTracks(
    state,
    [
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 24, y: 65, w: 10, h: 8 } },
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 54, y: 65, w: 10, h: 8 } },
    ],
    0.5,
    'RWY 27L',
    ROI,
    52.5,
    '12:00:00',
    271
  ).tracker;
  // Frame 2: Establish strong opposing velocities
  state = matchDetectionsToTracks(
    state,
    [
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 32, y: 65, w: 10, h: 8 } },
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 46, y: 65, w: 10, h: 8 } },
    ],
    0.5,
    'RWY 27L',
    ROI,
    52.5,
    '12:00:01',
    271
  ).tracker;
  // Frame 3: Cross past each other — AC-01 should follow rightward trajectory (x=42), AC-02 leftward (x=36)
  state = matchDetectionsToTracks(
    state,
    [
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 42, y: 65, w: 10, h: 8 } },
      { label: 'airplane', objectClass: 'aircraft', confidence: 0.9, box: { x: 36, y: 65, w: 10, h: 8 } },
    ],
    0.5,
    'RWY 27L',
    ROI,
    52.5,
    '12:00:02',
    271
  ).tracker;
  const ac1 = state.tracks.find((t) => t.id === 'AC-01')!;
  const ac2 = state.tracks.find((t) => t.id === 'AC-02')!;
  assert.ok(
    ac1.lastDetCx > ac2.lastDetCx,
    `Expected AC-01 (${ac1.lastDetCx}) to follow rightward crossing past AC-02 (${ac2.lastDetCx})`
  );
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
