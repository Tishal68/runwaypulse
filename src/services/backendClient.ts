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
