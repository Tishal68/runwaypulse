import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_DEDUPE_COOLDOWN_MS,
  STALE_THRESHOLD_MS,
  appendFlightRecords,
  appendRunwayEvents,
  createInitialRunwayStore,
  deriveMonitoringState,
  isAlertUnresolved,
  shouldDedupeAlert,
  transitionHazardAlert,
} from '../src/utils/runwayStore';
import { calculateBackoffMs } from '../src/services/backendClient';
import type { HazardAlert, LiveEvent } from '../src/types/aviation';

function makeAlert(overrides: Partial<HazardAlert> = {}): HazardAlert {
  return {
    id: 'hz-test-1',
    timestampUtc: '10:00:00',
    category: 'FOD',
    title: 'Test debris',
    description: 'Sample debris item',
    severity: 'Medium',
    status: 'Open',
    sector: 'RWY 27L · Sector A1',
    coordinates: '51.4701° N, 0.4543° W',
    confidence: 0.9,
    updatedAtUtc: '10:00:00',
    source: 'local_cv',
    dedupeKey: 'FOD:RWY 27L · Sector A1',
    lastTriggeredMs: 10000,
    auditTrail: [{ timestampUtc: '10:00:00', action: 'Alert created' }],
    ...overrides,
  };
}

function makeEvent(id: string, runway: 'RWY 27L' | 'RWY 09R' = 'RWY 27L'): LiveEvent {
  return {
    id,
    timestampUtc: '10:00:00',
    trackId: 'AC-01',
    message: `Event ${id}`,
    runway,
    severity: 'info',
  };
}

test('deriveMonitoringState covers local CV states accurately', () => {
  const base = {
    operatingMode: 'simulation' as const,
    connectionState: 'offline' as const,
    engineStatus: 'coco_ssd_ready' as const,
    hasVideoSource: false,
    videoPaused: false,
    videoBuffering: false,
    lastUpdatedMs: null as number | null,
    nowMs: 10000,
  };

  assert.equal(deriveMonitoringState(base), 'NO_FEED');
  assert.equal(
    deriveMonitoringState({ ...base, hasVideoSource: true, engineStatus: 'initializing' }),
    'MODEL_LOADING'
  );
  assert.equal(
    deriveMonitoringState({ ...base, hasVideoSource: true, videoBuffering: true }),
    'BUFFERING'
  );
  assert.equal(
    deriveMonitoringState({ ...base, hasVideoSource: true, videoPaused: true }),
    'PAUSED'
  );
  assert.equal(
    deriveMonitoringState({ ...base, hasVideoSource: true, lastUpdatedMs: null }),
    'BUFFERING'
  );
  assert.equal(
    deriveMonitoringState({ ...base, hasVideoSource: true, lastUpdatedMs: 8000 }),
    'LOCAL_CV_LIVE'
  );
  assert.equal(
    deriveMonitoringState({
      ...base,
      hasVideoSource: true,
      lastUpdatedMs: 10000 - STALE_THRESHOLD_MS - 1,
    }),
    'STALE'
  );
});

test('deriveMonitoringState covers backend connection and staleness states', () => {
  const base = {
    operatingMode: 'backend' as const,
    connectionState: 'offline' as const,
    engineStatus: 'motion_fallback' as const,
    hasVideoSource: false,
    videoPaused: false,
    videoBuffering: false,
    lastUpdatedMs: null as number | null,
    nowMs: 20000,
  };

  assert.equal(deriveMonitoringState(base), 'OFFLINE');
  assert.equal(deriveMonitoringState({ ...base, connectionState: 'connecting' }), 'BUFFERING');
  assert.equal(deriveMonitoringState({ ...base, connectionState: 'connected' }), 'BUFFERING');
  assert.equal(
    deriveMonitoringState({ ...base, connectionState: 'connected', lastUpdatedMs: 18500 }),
    'BACKEND_LIVE'
  );
  assert.equal(
    deriveMonitoringState({
      ...base,
      connectionState: 'connected',
      hasVideoSource: true,
      videoPaused: true,
      lastUpdatedMs: 18500,
    }),
    'PAUSED'
  );
  assert.equal(
    deriveMonitoringState({
      ...base,
      connectionState: 'connected',
      lastUpdatedMs: 20000 - STALE_THRESHOLD_MS - 500,
    }),
    'STALE'
  );
});

test('transitionHazardAlert enforces notes, reopen confirmation, and auditTrail', () => {
  const open = makeAlert({ status: 'Open' });

  // Open -> Acknowledged
  const ack = transitionHazardAlert(open, { nextStatus: 'Acknowledged', nowUtc: '10:01:00' });
  assert.equal(ack.ok, true);
  if (!ack.ok) return;
  assert.equal(ack.alert.status, 'Acknowledged');
  assert.equal(ack.alert.auditTrail?.length, 2);

  // Cannot jump Open -> Resolved directly
  const badJump = transitionHazardAlert(open, {
    nextStatus: 'Resolved',
    nowUtc: '10:01:00',
    note: 'Done',
  });
  assert.equal(badJump.ok, false);

  // Acknowledged -> Dispatched assigns default unit
  const disp = transitionHazardAlert(ack.alert, { nextStatus: 'Dispatched', nowUtc: '10:02:00' });
  assert.equal(disp.ok, true);
  if (!disp.ok) return;
  assert.equal(disp.alert.dispatchedUnit, 'OPS-Unit 1');
  assert.equal(disp.alert.auditTrail?.length, 3);

  // Dispatched -> Resolved requires non-empty note
  const missingNote = transitionHazardAlert(disp.alert, {
    nextStatus: 'Resolved',
    nowUtc: '10:03:00',
    note: '   ',
  });
  assert.equal(missingNote.ok, false);

  const resolved = transitionHazardAlert(disp.alert, {
    nextStatus: 'Resolved',
    nowUtc: '10:03:00',
    note: 'Debris removed and swept',
  });
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.alert.status, 'Resolved');
  assert.equal(resolved.alert.auditTrail?.length, 4);
  assert.equal(resolved.alert.auditTrail?.[3].note, 'Debris removed and swept');

  // Resolved -> Open requires explicit confirmation
  const noConfirm = transitionHazardAlert(resolved.alert, {
    nextStatus: 'Open',
    nowUtc: '10:04:00',
  });
  assert.equal(noConfirm.ok, false);

  const reopened = transitionHazardAlert(resolved.alert, {
    nextStatus: 'Open',
    nowUtc: '10:04:00',
    confirmReopen: true,
    note: 'Follow-up inspection requested',
  });
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.alert.status, 'Open');
  assert.equal(reopened.alert.dispatchedUnit, undefined);
  assert.equal(reopened.alert.auditTrail?.length, 5);
});

test('shouldDedupeAlert suppresses duplicates within cooldown and ignores resolved alerts', () => {
  const existing = [
    makeAlert({
      status: 'Open',
      dedupeKey: 'Incursion:RWY 27L',
      lastTriggeredMs: 10000,
    }),
    makeAlert({
      id: 'hz-resolved',
      status: 'Resolved',
      dedupeKey: 'FOD:RWY 09R',
      lastTriggeredMs: 10000,
    }),
  ];

  assert.equal(shouldDedupeAlert(existing, 'Incursion:RWY 27L', 15000), true);
  assert.equal(
    shouldDedupeAlert(existing, 'Incursion:RWY 27L', 10000 + ALERT_DEDUPE_COOLDOWN_MS),
    false
  );
  assert.equal(shouldDedupeAlert(existing, 'FOD:RWY 09R', 12000), false);
});

test('isAlertUnresolved excludes only Resolved alerts', () => {
  assert.equal(isAlertUnresolved('Open'), true);
  assert.equal(isAlertUnresolved('Acknowledged'), true);
  assert.equal(isAlertUnresolved('Dispatched'), true);
  assert.equal(isAlertUnresolved('Resolved'), false);
});

test('per-runway store isolates RWY 27L and RWY 09R state cleanly', () => {
  const store = createInitialRunwayStore('10:00:00');
  const next27 = appendRunwayEvents(
    store['RWY 27L'].events,
    [makeEvent('e1', 'RWY 27L')],
    false
  );
  assert.equal(next27.events.length, 2);
  assert.equal(store['RWY 09R'].events.length, 1);
  assert.equal(store['RWY 09R'].events[0].runway, 'RWY 09R');
});

test('appendRunwayEvents and appendFlightRecords enforce ring-buffer truncation flags', () => {
  const eventsRes = appendRunwayEvents(
    [makeEvent('e0'), makeEvent('e1')],
    [makeEvent('e1'), makeEvent('e2'), makeEvent('e3')],
    false,
    3
  );
  assert.equal(eventsRes.events.length, 3);
  assert.equal(eventsRes.truncated, true);
  assert.equal(eventsRes.events[0].id, 'e2');

  const flightsRes = appendFlightRecords(['f1', 'f2'], ['f3'], false, 2);
  assert.deepEqual(flightsRes.items, ['f3', 'f1']);
  assert.equal(flightsRes.truncated, true);
});

test('calculateBackoffMs grows exponentially and caps at 30 seconds', () => {
  assert.equal(calculateBackoffMs(0), 1000);
  assert.equal(calculateBackoffMs(1), 2000);
  assert.equal(calculateBackoffMs(2), 4000);
  assert.equal(calculateBackoffMs(3), 8000);
  assert.equal(calculateBackoffMs(4), 16000);
  assert.equal(calculateBackoffMs(5), 30000);
  assert.equal(calculateBackoffMs(10), 30000);
  assert.equal(calculateBackoffMs(-2), 1000);
});
