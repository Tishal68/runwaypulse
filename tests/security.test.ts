import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BACKEND_URL_LENGTH,
  VIEWBOX_H,
  VIEWBOX_W,
  isInsecureRemoteHttp,
  safeParseJson,
  validateBackendUrl,
  validateDetectorSettings,
  validateFlightRecord,
  validateHazardAlert,
  validateRunwayCalibration,
  validateTelemetryPayload,
} from '../src/utils/validators';
import { buildStreamUrl, buildWsTelemetryUrl } from '../src/services/backendClient';
import { flightsToCsv } from '../src/utils/cvTracker';
import type { FlightRecord } from '../src/types/aviation';

test('safeParseJson returns null for malformed JSON instead of throwing', () => {
  assert.equal(safeParseJson('{bad json'), null);
  assert.equal(safeParseJson(null), null);
  assert.deepEqual(safeParseJson('{"ok":true}'), { ok: true });
});

test('validateBackendUrl rejects dangerous schemes, credentials, and oversized URLs', () => {
  assert.equal(validateBackendUrl('javascript:alert(1)').valid, false);
  assert.equal(validateBackendUrl('ftp://example.com').valid, false);
  assert.equal(validateBackendUrl('http://user:pass@localhost:8000').valid, false);
  assert.equal(validateBackendUrl(`http://localhost:8000/${'a'.repeat(MAX_BACKEND_URL_LENGTH)}`).valid, false);
  assert.deepEqual(validateBackendUrl('https://tower.example.com:8443/api/'), {
    valid: true,
    normalized: 'https://tower.example.com:8443/api',
  });
});

test('isInsecureRemoteHttp flags plaintext remote HTTP but allows localhost and HTTPS', () => {
  assert.equal(isInsecureRemoteHttp('http://localhost:8000'), false);
  assert.equal(isInsecureRemoteHttp('http://127.0.0.1:8000'), false);
  assert.equal(isInsecureRemoteHttp('https://tower.example.com'), false);
  assert.equal(isInsecureRemoteHttp('http://tower.example.com:8000'), true);
  assert.equal(isInsecureRemoteHttp('invalid'), false);
});

test('buildStreamUrl and buildWsTelemetryUrl return empty string on invalid URLs', () => {
  assert.equal(buildStreamUrl('javascript:alert(1)'), '');
  assert.equal(buildWsTelemetryUrl('http://user:pass@host:8000'), '');
  assert.equal(buildStreamUrl('http://localhost:8000/'), 'http://localhost:8000/api/stream');
  assert.equal(
    buildWsTelemetryUrl('https://tower.example.com/'),
    'wss://tower.example.com/ws/telemetry'
  );
});

test('validateDetectorSettings clamps out-of-range values and falls back on bad types', () => {
  const clamped = validateDetectorSettings({
    confidenceThreshold: 5.0,
    nmsIouThreshold: -1,
    incursionConfirmFrames: 99,
    motionDiffThreshold: 2,
    modelBase: 'invalid_model',
    autoCaptureIncursions: 'yes',
  });

  assert.equal(clamped.confidenceThreshold, 0.85);
  assert.equal(clamped.nmsIouThreshold, 0.2);
  assert.equal(clamped.incursionConfirmFrames, 8);
  assert.equal(clamped.motionDiffThreshold, 18);
  assert.equal(clamped.modelBase, 'lite_mobilenet_v2');
  assert.equal(clamped.autoCaptureIncursions, true);
});

test('validateRunwayCalibration rejects out-of-bounds or malformed polygons', () => {
  const valid = {
    roiPoints: [
      { x: 10, y: 10 },
      { x: VIEWBOX_W - 10, y: 10 },
      { x: VIEWBOX_W - 10, y: VIEWBOX_H - 10 },
      { x: 10, y: VIEWBOX_H - 10 },
    ],
    tdzTop: { x: 500, y: 100 },
    tdzBottom: { x: 500, y: 450 },
  };
  assert.deepEqual(validateRunwayCalibration(valid), valid);

  assert.equal(validateRunwayCalibration({ ...valid, roiPoints: [{ x: 1, y: 2 }] }), null);
  assert.equal(
    validateRunwayCalibration({
      ...valid,
      tdzTop: { x: VIEWBOX_W + 50, y: 100 },
    }),
    null
  );
  assert.equal(validateRunwayCalibration('nope'), null);
});

test('validateTelemetryPayload strips invalid entries and rejects empty/malformed messages', () => {
  assert.equal(validateTelemetryPayload(null), null);
  assert.equal(validateTelemetryPayload({ unknown: 123 }), null);
  assert.equal(validateTelemetryPayload({ latencyMs: -5 }), null);

  const parsed = validateTelemetryPayload({
    runway: 'RWY 27L',
    latencyMs: 24.5,
    fps: 18,
    activeTracks: [
      {
        id: 'AC-01',
        callsign: 'UAL123',
        aircraftType: 'B737',
        objectClass: 'aircraft',
        phase: 'Rollout',
        x: 150, // clamped to 100
        y: 40,
        w: 12,
        h: 8,
        confidence: 1.5, // clamped to 1
      },
      { id: 123 }, // dropped
    ],
  });

  assert.ok(parsed);
  assert.equal(parsed.runway, 'RWY 27L');
  assert.equal(parsed.activeTracks?.length, 1);
  assert.equal(parsed.activeTracks?.[0].x, 100);
  assert.equal(parsed.activeTracks?.[0].confidence, 1);
});

test('validateFlightRecord and validateHazardAlert reject unsafe image URLs and malformed records', () => {
  assert.equal(validateFlightRecord({ id: 'x' }), null);
  assert.equal(validateHazardAlert({ id: 'x' }), null);

  const flight = validateFlightRecord({
    id: 'f-1',
    timestampUtc: '10:00:00',
    trackId: 'AC-01',
    callsign: 'BAW1',
    aircraftType: 'A320',
    runway: 'RWY 27L',
    operation: 'Landing',
    touchdownQuality: 'Smooth',
    status: 'Cleared',
    rotSec: 40,
    snapshotDataUrl: 'javascript:alert(1)',
  });
  assert.ok(flight);
  assert.equal(flight.snapshotDataUrl, undefined);

  const alert = validateHazardAlert({
    id: 'h-1',
    timestampUtc: '10:00:00',
    category: 'FOD',
    title: 'Debris',
    description: 'Bolt',
    severity: 'Critical',
    status: 'Open',
    sector: 'RWY 27L',
    imageUrl: 'javascript:alert(1)',
  });
  assert.ok(alert);
  assert.equal(alert.imageUrl, undefined);
});

test('flightsToCsv neutralizes spreadsheet formulas (CWE-1236) and escapes RFC-4180 quotes', () => {
  const rows: FlightRecord[] = [
    {
      id: '1',
      timestampUtc: '10:00:00',
      trackId: '=CMD()',
      callsign: '+1234',
      aircraftType: '-2+3',
      runway: 'RWY 27L',
      operation: 'Landing',
      touchdownQuality: 'Smooth',
      rotSec: 41.2,
      status: 'Cleared',
      maxSpeedKt: 130,
      tdzOffsetM: 350,
      exitTaxiway: '@SUM, "A5"',
      confidence: 0.92,
      snapshotVariant: 'day',
      bboxSnapshot: { x: 10, y: 10, w: 10, h: 10 },
      timeline: [],
      source: 'local_cv',
      calibrated: false,
    },
  ];

  const csv = flightsToCsv(rows);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes("'=CMD()"));
  assert.ok(lines[1].includes("'+1234"));
  assert.ok(lines[1].includes("'-2+3"));
  assert.ok(lines[1].includes(`"'@SUM, ""A5"""`));
  assert.ok(lines[1].includes('local_cv'));
  assert.ok(lines[1].includes('NO (EST.)'));
});
