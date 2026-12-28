import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTurnaroundMilestone,
  computePerspectiveScale,
  createInitialSimulationState,
  filterFlights,
  formatCountdown,
  formatRot,
  formatUtcTime,
  stepSimulation,
  transitionAlertStatus,
  validateBackendUrl,
} from '../src/utils/simulation';
import type { FlightRecord, TurnaroundAircraft } from '../src/types/aviation';

test('formatUtcTime formats UTC hours, minutes, and seconds with padding', () => {
  const d = new Date('2026-12-26T04:05:09Z');
  assert.equal(formatUtcTime(d), '04:05:09');
});

test('formatCountdown handles positive and negative TOBT durations', () => {
  assert.equal(formatCountdown(125), '02:05');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-65), '-01:05');
});

test('formatRot clamps invalid or negative durations safely', () => {
  assert.equal(formatRot(42.36), '42.4');
  assert.equal(formatRot(-3), '0.0');
  assert.equal(formatRot(Number.NaN), '0.0');
});

test('computePerspectiveScale grows monotonically from horizon to threshold', () => {
  const nearHorizon = computePerspectiveScale(18, 18);
  const mid = computePerspectiveScale(55, 18);
  const nearThreshold = computePerspectiveScale(92, 18);
  assert.ok(nearHorizon < mid);
  assert.ok(mid < nearThreshold);
});

test('transitionAlertStatus cycles Open -> Acknowledged -> Dispatched -> Resolved -> Open', () => {
  assert.equal(transitionAlertStatus('Open'), 'Acknowledged');
  assert.equal(transitionAlertStatus('Acknowledged'), 'Dispatched');
  assert.equal(transitionAlertStatus('Dispatched'), 'Resolved');
  assert.equal(transitionAlertStatus('Resolved'), 'Open');
});

test('validateBackendUrl validates and strips trailing slash', () => {
  assert.deepEqual(validateBackendUrl('http://localhost:8000/'), {
    valid: true,
    normalized: 'http://localhost:8000',
  });
  assert.equal(validateBackendUrl('').valid, false);
  assert.equal(validateBackendUrl('ftp://localhost:8000').valid, false);
  assert.equal(validateBackendUrl('not-a-url').valid, false);
});

test('filterFlights filters by operation and search query across fields', () => {
  const rows: FlightRecord[] = [
    {
      id: '1',
      timestampUtc: '09:10:00',
      trackId: 'AC-04',
      callsign: 'UAL412',
      aircraftType: 'B737-800',
      runway: 'RWY 27L',
      operation: 'Landing',
      touchdownQuality: 'Smooth',
      rotSec: 44.2,
      status: 'Cleared',
      maxSpeedKt: 138,
      tdzOffsetM: 380,
      exitTaxiway: 'A5',
      confidence: 0.96,
      snapshotVariant: 'day',
      bboxSnapshot: { x: 45, y: 40, w: 12, h: 8 },
      timeline: [],
    },
    {
      id: '2',
      timestampUtc: '09:14:00',
      trackId: 'GV-02',
      callsign: 'OPS-2',
      aircraftType: 'Airside Patrol',
      runway: 'RWY 27L',
      operation: 'Incursion',
      touchdownQuality: 'N/A',
      rotSec: 12.8,
      status: 'Alert',
      maxSpeedKt: 21,
      tdzOffsetM: 0,
      exitTaxiway: 'B2',
      confidence: 0.91,
      snapshotVariant: 'day',
      bboxSnapshot: { x: 60, y: 65, w: 5, h: 4 },
      timeline: [],
    },
  ];

  assert.equal(filterFlights(rows, '', 'All').length, 2);
  assert.equal(filterFlights(rows, '', 'Landing').length, 1);
  assert.equal(filterFlights(rows, 'ual', 'All').length, 1);
  assert.equal(filterFlights(rows, 'gv-02', 'Incursion').length, 1);
  assert.equal(filterFlights(rows, 'gv-02', 'Landing').length, 0);
});

test('advanceTurnaroundMilestone progresses active milestone and stamps UTC time', () => {
  const ac: TurnaroundAircraft = {
    id: 't1',
    flightNumber: 'BAW178',
    aircraftType: 'B777-300ER',
    gate: 'B14',
    origin: 'EGLL',
    destination: 'KJFK',
    arrivedUtc: '09:00:00',
    tobtRemainingSec: 900,
    currentStepIndex: 1,
    groundHandler: 'Menzies',
    milestones: [
      { key: 'chocks_on', label: 'Chocks On', completedAtUtc: '09:00:10' },
      { key: 'jetbridge_docked', label: 'Jetbridge Docked', active: true },
      { key: 'refueling', label: 'Refueling' },
      { key: 'baggage_catering', label: 'Baggage & Catering' },
      { key: 'boarding', label: 'Boarding' },
      { key: 'pushback', label: 'Pushback' },
    ],
  };

  const next = advanceTurnaroundMilestone(ac, '09:05:00');
  assert.equal(next.currentStepIndex, 2);
  assert.equal(next.milestones[1].completedAtUtc, '09:05:00');
  assert.equal(next.milestones[2].active, true);
});

test('stepSimulation advances ROT timer and records completed aircraft movements', () => {
  let sim = createInitialSimulationState('RWY 27L', new Date('2026-12-26T09:00:00Z'));
  const initialRot = sim.tracks[0].rotSec;
  const initialMovements = sim.movementsToday;
  let recordedAny = false;

  for (let i = 0; i < 80; i++) {
    sim = stepSimulation(sim, 0.25, new Date(Date.parse('2026-12-26T09:00:00Z') + i * 250));
    if (sim.recentCompletions.length > 0) {
      recordedAny = true;
    }
    if (i === 2) {
      assert.ok(sim.tracks[0].rotSec > initialRot, 'ROT should increment while aircraft is in ROI');
    }
  }

  assert.equal(recordedAny, true, 'At least one aircraft cycle should complete and archive');
  assert.ok(sim.movementsToday > initialMovements);
});
