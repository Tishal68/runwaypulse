import type {
  ConnectionTestResult,
  FlightRecord,
  HazardAlert,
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
  latencyMs: number;
  imageWidth: number;
  imageHeight: number;
  slicesRun: number;
  sahiUsed: boolean;
  provider: string;
  modelPath: string;
  source: string;
}

export async function detectImageWithBackend(
  baseUrl: string,
  file: File,
  opts?: { conf?: number; iou?: number; sahi?: boolean }
): Promise<{ ok: true; data: BackendDetectImageResponse } | { ok: false; error: string }> {
  const { valid, normalized } = validateBackendUrl(baseUrl);
  if (!valid) return { ok: false, error: 'Invalid backend URL.' };
  const params = new URLSearchParams();
  if (opts?.conf !== undefined) params.set('conf', String(opts.conf));
  if (opts?.iou !== undefined) params.set('iou', String(opts.iou));
  if (opts?.sahi !== undefined) params.set('sahi', String(opts.sahi));
  const form = new FormData();
  form.append('file', file);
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
