import type {
  ConnectionTestResult,
  FlightRecord,
  HazardAlert,
  ObjectClass,
} from '../types/aviation';
import {
  validateBackendUrl,
  validateFlightRecord,
  validateHazardAlert,
} from '../utils/validators';

export function buildStreamUrl(baseUrl: string): string {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid || !normalized) return '';
  return `${normalized}/api/stream`;
}

export function buildWsTelemetryUrl(baseUrl: string): string {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid || !normalized) return '';
  const wsProto = normalized.startsWith('https://') ? 'wss://' : 'ws://';
  const rest = normalized.replace(/^https?:\/\//, '');
  return `${wsProto}${rest}/ws/telemetry`;
}

/**
 * Exponential backoff delay for WebSocket reconnection: 1s -> 2s -> 4s -> 8s -> 16s -> 30s max.
 */
export function calculateBackoffMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(30000, 1000 * Math.pow(2, safeAttempt));
}

async function fetchWithTimeout(url: string, timeoutMs = 3500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function testBackendConnection(rawUrl: string): Promise<ConnectionTestResult> {
  const validated = validateBackendUrl(rawUrl);
  if (!validated.valid) {
    return { ok: false, message: validated.error ?? 'Invalid backend URL.' };
  }

  const base = validated.normalized;
  const start = performance.now();

  try {
    const [healthRes, flightsRes, alertsRes] = await Promise.allSettled([
      fetchWithTimeout(`${base}/health`, 3000),
      fetchWithTimeout(`${base}/api/flights`, 3000),
      fetchWithTimeout(`${base}/api/alerts`, 3000),
    ]);

    const latencyMs = Math.round(performance.now() - start);
    const healthOk = healthRes.status === 'fulfilled' && healthRes.value.ok;
    const flightsOk = flightsRes.status === 'fulfilled' && flightsRes.value.ok;
    const alertsOk = alertsRes.status === 'fulfilled' && alertsRes.value.ok;

    if (healthOk || flightsOk || alertsOk) {
      return {
        ok: true,
        latencyMs,
        message: `Connected to FastAPI backend (${latencyMs} ms).`,
        endpoints: { health: healthOk, flights: flightsOk, alerts: alertsOk },
      };
    }

    const anyFulfilled =
      healthRes.status === 'fulfilled' ||
      flightsRes.status === 'fulfilled' ||
      alertsRes.status === 'fulfilled';

    if (!anyFulfilled) {
      const isHttpsOrigin =
        typeof window !== 'undefined' && window.location?.protocol === 'https:';
      const isLoopbackTarget = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base);

      return {
        ok: false,
        latencyMs,
        message:
          isHttpsOrigin && isLoopbackTarget
            ? `Browser blocked request to ${base} from this HTTPS page (Brave Shields, Private Network Access, or CORS). Allow local network access in site settings, open the UI locally at http://localhost:4173, or expose FastAPI over an HTTPS URL.`
            : `Unable to reach ${base}. Ensure FastAPI + YOLO11m is running on port 8000 with CORS enabled (or try http://127.0.0.1:8000).`,
        endpoints: { health: false, flights: false, alerts: false },
      };
    }

    return {
      ok: false,
      latencyMs,
      message:
        'Backend responded without valid /health, /api/flights, or /api/alerts routes. Check FastAPI server logs and CORS headers.',
      endpoints: { health: false, flights: false, alerts: false },
    };
  } catch {
    return {
      ok: false,
      message: `Unable to reach ${base}. Ensure FastAPI + YOLO11m is running with CORS enabled, or continue in Local Video CV mode.`,
      endpoints: { health: false, flights: false, alerts: false },
    };
  }
}

export async function fetchBackendFlights(baseUrl: string): Promise<FlightRecord[] | null> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return null;
  try {
    const res = await fetchWithTimeout(`${normalized}/api/flights`, 4000);
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return null;
    return data
      .map(validateFlightRecord)
      .filter((item): item is FlightRecord => item !== null);
  } catch {
    return null;
  }
}

export async function fetchBackendAlerts(baseUrl: string): Promise<HazardAlert[] | null> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return null;
  try {
    const res = await fetchWithTimeout(`${normalized}/api/alerts`, 4000);
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return null;
    return data
      .map(validateHazardAlert)
      .filter((item): item is HazardAlert => item !== null);
  } catch {
    return null;
  }
}

export async function calibrateRunwayHomography(
  baseUrl: string,
  runwayId: string,
  points: Array<{ image_xy: [number, number]; world_xy_m: [number, number] }>,
  apiKey?: string
): Promise<{ ok: boolean; rmseM?: number; matrix?: number[][]; error?: string }> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return { ok: false, error: 'Invalid backend URL.' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers['X-API-Key'] = apiKey;
      const res = await fetch(
        `${normalized}/api/runways/${encodeURIComponent(runwayId)}/calibrate`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ points }),
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        return { ok: false, error: `Calibration failed (HTTP ${res.status}).` };
      }
      const data = (await res.json()) as {
        reprojectionRmseM?: number;
        homographyMatrix?: number[][];
      };
      return { ok: true, rmseM: data.reprojectionRmseM, matrix: data.homographyMatrix };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, error: 'Unable to reach calibration endpoint.' };
  }
}

export async function fetchNearbyAdsb(baseUrl: string): Promise<unknown | null> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return null;
  try {
    const res = await fetchWithTimeout(`${normalized}/api/adsb/nearby`, 4000);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchBackendAnalyticsSummary(
  baseUrl: string,
  runway?: string
): Promise<unknown | null> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return null;
  const qs = runway ? `?runway=${encodeURIComponent(runway)}` : '';
  try {
    const res = await fetchWithTimeout(`${normalized}/api/analytics/summary${qs}`, 4000);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface BackendModelStatus {
  loaded: boolean;
  modelPath: string | null;
  provider: string | null;
  inputSize: [number, number];
  classes: Record<string, string>;
  lastLatencyMs: number | null;
  error: string | null;
  evalReport: {
    split?: string;
    map50?: number;
    map50_95?: number;
    fod_recall?: number | null;
  } | null;
  scopeNote: string;
}

export async function fetchModelStatus(baseUrl: string): Promise<BackendModelStatus | null> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return null;
  try {
    const res = await fetchWithTimeout(`${normalized}/api/model/status`, 5000);
    if (!res.ok) return null;
    return (await res.json()) as BackendModelStatus;
  } catch {
    return null;
  }
}

export interface BackendImageDetection {
  className: string;
  confidence: number;
  bboxPct: { x: number; y: number; w: number; h: number };
  bboxPx: { x1: number; y1: number; x2: number; y2: number };
}

export interface BackendDetectImageResponse {
  detections: BackendImageDetection[];
  count: number;
  filteredLargeFodCount?: number;
  latencyMs: number;
  imageWidth: number;
  imageHeight: number;
  slicesRun: number;
  sahiUsed: boolean;
  provider: string;
  modelPath: string;
  source: string;
}

export function mapBackendClassToObjectClass(clsName: string): ObjectClass {
  switch (clsName) {
    case 'aircraft_surface':
    case 'aircraft_airborne':
    case 'airplane':
      return 'aircraft';
    case 'ground_vehicle':
    case 'vehicle':
    case 'truck':
    case 'car':
      return 'vehicle';
    case 'person':
    case 'worker':
      return 'person';
    case 'wildlife_bird':
    case 'bird':
      return 'wildlife';
    case 'fod_debris':
    default:
      return 'motion';
  }
}

export async function checkStreamAvailable(
  baseUrl: string,
  runwayId?: string,
  forceStreamProbe = false
): Promise<{ available: boolean; detail?: string }> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return { available: false, detail: 'Invalid backend URL.' };

  if (!forceStreamProbe) {
    try {
      const readyRes = await fetchWithTimeout(`${normalized}/api/ready`, 2500);
      if (readyRes.ok) {
        const readyJson = (await readyRes.json()) as { streamAttached?: boolean };
        if (readyJson.streamAttached === false) {
          return {
            available: false,
            detail: 'No hardware RTSP camera worker attached. Upload a video clip below to run live FastAPI YOLO11m.',
          };
        }
      }
    } catch {
      return { available: false, detail: 'Unable to reach FastAPI /api/ready.' };
    }
  }

  const suffix = runwayId ? `/${encodeURIComponent(runwayId)}` : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${normalized}/api/stream${suffix}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (res.ok) {
      controller.abort(); // Do not buffer infinite MJPEG body in probe
      return { available: true };
    }
    let detail: string | undefined;
    try {
      const body = (await res.json()) as { detail?: string };
      detail = body.detail;
    } catch {
      detail = `HTTP ${res.status}`;
    }
    return { available: false, detail };
  } catch {
    return { available: false, detail: 'Unable to reach /api/stream.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function detectImageWithBackend(
  baseUrl: string,
  file: Blob | File,
  opts?: { conf?: number; iou?: number; sahi?: boolean; maxFodAreaPct?: number }
): Promise<{ ok: true; data: BackendDetectImageResponse } | { ok: false; error: string }> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return { ok: false, error: 'Invalid backend URL.' };
  const params = new URLSearchParams();
  if (opts?.conf !== undefined) params.set('conf', String(opts.conf));
  if (opts?.iou !== undefined) params.set('iou', String(opts.iou));
  if (opts?.sahi !== undefined) params.set('sahi', String(opts.sahi));
  if (opts?.maxFodAreaPct !== undefined) {
    params.set('max_fod_area_pct', String(opts.maxFodAreaPct));
  }
  const form = new FormData();
  const filename = file instanceof File && file.name ? file.name : 'frame.jpg';
  form.append('file', file, filename);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${normalized}/api/detect/image?${params.toString()}`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Detection failed (HTTP ${res.status}).` };
    }
    const data = (await res.json()) as BackendDetectImageResponse;
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Unable to reach /api/detect/image.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function postTelemetryIngest(
  baseUrl: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(`${normalized}/api/telemetry/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export async function createBackendFlight(
  baseUrl: string,
  record: FlightRecord
): Promise<boolean> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return false;
  try {
    const res = await fetch(`${normalized}/api/flights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: record.id,
        timestampUtc: record.timestampUtc,
        trackId: record.trackId,
        callsign: record.callsign,
        aircraftType: record.aircraftType,
        runway: record.runway,
        operation: record.operation,
        touchdownQuality: record.touchdownQuality,
        rotSec: record.rotSec,
        status: record.status,
        maxSpeedKt: record.maxSpeedKt,
        tdzOffsetM: record.tdzOffsetM,
        exitTaxiway: record.exitTaxiway,
        confidence: record.confidence,
        source: 'backend',
        calibrated: Boolean(record.calibrated),
        bboxSnapshot: record.bboxSnapshot,
        timeline: record.timeline,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createBackendAlert(
  baseUrl: string,
  alert: HazardAlert
): Promise<boolean> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return false;
  try {
    const res = await fetch(`${normalized}/api/alerts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: alert.id,
        timestampUtc: alert.timestampUtc,
        category: alert.category,
        title: alert.title,
        description: alert.description,
        severity: alert.severity,
        sector: alert.sector,
        coordinates: alert.coordinates,
        confidence: alert.confidence,
        source: 'backend',
        dedupeKey: alert.dedupeKey,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function transitionBackendAlertStatus(
  baseUrl: string,
  alertId: string,
  req: { nextStatus: string; note?: string; confirmReopen?: boolean }
): Promise<boolean> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return false;
  try {
    const res = await fetch(
      `${normalized}/api/alerts/${encodeURIComponent(alertId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
