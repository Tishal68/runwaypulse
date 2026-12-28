import { performance } from 'node:perf_hooks';
import {
  applyNMS,
  createEmptyTrackerState,
  DEFAULT_DETECTOR_SETTINGS,
  detectMotionBlobsFromFrames,
  flightsToCsv,
  matchDetectionsToTracks,
  parseSvgPolygonToPercent,
  type RawDetection,
} from '../src/utils/cvTracker';
import { filterFlights } from '../src/utils/simulation';
import type { FlightRecord } from '../src/types/aviation';

const ROI = parseSvgPolygonToPercent('100,320 900,320 960,500 40,500', 1000, 562.5);

function makeDetections(count: number): RawDetection[] {
  const out: RawDetection[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      label: i % 5 === 0 ? 'truck' : 'airplane',
      objectClass: i % 5 === 0 ? 'vehicle' : 'aircraft',
      confidence: 0.45 + ((i * 37) % 50) / 100,
      box: {
        x: (i * 13) % 85,
        y: 35 + ((i * 11) % 45),
        w: 6 + (i % 6),
        h: 4 + (i % 4),
      },
    });
  }
  return out;
}

function makeFlights(count: number): FlightRecord[] {
  const out: FlightRecord[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `flt-${i}`,
      timestampUtc: `${String(Math.floor(i / 60) % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:10`,
      trackId: `AC-${String((i % 99) + 1).padStart(2, '0')}`,
      callsign: `RP${1000 + (i % 8999)}`,
      aircraftType: i % 3 === 0 ? 'B777-300ER' : i % 3 === 1 ? 'A321neo' : 'B737-800',
      runway: i % 2 === 0 ? 'RWY 27L' : 'RWY 09R',
      operation: i % 10 === 0 ? 'Incursion' : i % 2 === 0 ? 'Landing' : 'Takeoff',
      touchdownQuality: i % 4 === 0 ? 'Long' : i % 2 === 0 ? 'Smooth' : 'Firm',
      rotSec: 32 + (i % 35),
      status: i % 10 === 0 ? 'Alert' : i % 6 === 0 ? 'Flagged' : 'Cleared',
      maxSpeedKt: 120 + (i % 45),
      tdzOffsetM: 250 + (i % 300),
      exitTaxiway: `A${(i % 7) + 1}`,
      confidence: 0.6 + ((i * 7) % 39) / 100,
      snapshotVariant: i % 2 === 0 ? 'day' : 'night',
      bboxSnapshot: { x: 40, y: 40, w: 12, h: 8 },
      timeline: [],
    });
  }
  return out;
}

function printSection(title: string) {
  console.log(`\n=== ${title} ===`);
}

printSection('1. NMS Scaling (applyNMS, 200 iterations each)');
for (const n of [20, 100, 500, 1000]) {
  const dets = makeDetections(n);
  const t0 = performance.now();
  let kept = 0;
  for (let i = 0; i < 200; i++) {
    kept = applyNMS(dets, 0.42).length;
  }
  const avgMs = (performance.now() - t0) / 200;
  console.log(`  N=${String(n).padStart(4)} dets -> ${avgMs.toFixed(3)} ms/frame (kept ${kept})`);
}

printSection('2. Multi-Object Tracker Scaling (matchDetectionsToTracks, 200 frames)');
for (const n of [1, 5, 20, 50]) {
  let state = createEmptyTrackerState();
  const base = makeDetections(n);
  const t0 = performance.now();
  for (let f = 0; f < 200; f++) {
    const moved = base.map((d, idx) => ({
      ...d,
      box: { ...d.box, x: (d.box.x + f * 0.25 + idx * 0.05) % 88 },
    }));
    const res = matchDetectionsToTracks(
      state,
      moved,
      0.22,
      'RWY 27L',
      ROI,
      52.5,
      '12:00:00',
      271,
      DEFAULT_DETECTOR_SETTINGS
    );
    state = res.tracker;
  }
  const avgMs = (performance.now() - t0) / 200;
  console.log(`  Targets=${String(n).padStart(2)} -> ${avgMs.toFixed(3)} ms/frame (active tracks: ${state.tracks.length}, aircraft IDs issued: ${state.nextAircraftNum - 1})`);
}

printSection('3. Motion Blob Detection Scaling (detectMotionBlobsFromFrames, 50 frames)');
for (const [w, h] of [
  [240, 135],
  [480, 270],
] as const) {
  const total = w * h;
  const bg = new Float32Array(total).fill(110);
  const gray = new Uint8Array(total).fill(110);
  // Inject two moving rectangular blobs
  for (let y = Math.floor(h * 0.55); y < Math.floor(h * 0.72); y++) {
    for (let x = Math.floor(w * 0.25); x < Math.floor(w * 0.35); x++) {
      gray[y * w + x] = 220;
    }
    for (let x = Math.floor(w * 0.6); x < Math.floor(w * 0.7); x++) {
      gray[y * w + x] = 210;
    }
  }
  const t0 = performance.now();
  let found = 0;
  for (let f = 0; f < 50; f++) {
    found = detectMotionBlobsFromFrames(gray, bg, w, h, 28, 6).length;
  }
  const avgMs = (performance.now() - t0) / 50;
  console.log(`  ${w}x${h} (${total.toLocaleString()} px) -> ${avgMs.toFixed(3)} ms/frame (blobs: ${found})`);
}

printSection('4. Flight Archive Filtering Scaling (filterFlights, 50 iterations)');
for (const n of [100, 1000, 10000, 50000]) {
  const rows = makeFlights(n);
  const t0 = performance.now();
  let matched = 0;
  for (let i = 0; i < 50; i++) {
    matched = filterFlights(rows, 'A321', 'Landing').length;
  }
  const avgMs = (performance.now() - t0) / 50;
  console.log(`  Rows=${String(n).padStart(5)} -> ${avgMs.toFixed(3)} ms/query (matched ${matched})`);
}

printSection('5. CSV Export Throughput (flightsToCsv)');
for (const n of [100, 1000, 10000]) {
  const rows = makeFlights(n);
  const t0 = performance.now();
  const csv = flightsToCsv(rows);
  const ms = performance.now() - t0;
  console.log(`  Rows=${String(n).padStart(5)} -> ${ms.toFixed(2)} ms (${(csv.length / 1024).toFixed(1)} KB)`);
}
