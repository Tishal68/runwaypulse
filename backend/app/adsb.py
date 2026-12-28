"""Optional ADS-B feed adapter (dump1090 / OpenSky) and CV track correlation."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import httpx

from .config import settings


@dataclass
class AdsbAircraft:
    icao_hex: str
    callsign: str
    lat: float
    lon: float
    altitude_ft: float | None
    ground_speed_kt: float | None
    heading_deg: float | None
    aircraft_type: str | None = None
    distance_km: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "icaoHex": self.icao_hex,
            "callsign": self.callsign,
            "lat": self.lat,
            "lon": self.lon,
            "altitudeFt": self.altitude_ft,
            "groundSpeedKt": self.ground_speed_kt,
            "headingDeg": self.heading_deg,
            "aircraftType": self.aircraft_type,
            "distanceKm": round(self.distance_km, 2) if self.distance_km is not None else None,
        }


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def local_meters_to_latlon(
    x_m: float, y_m: float, ref_lat: float, ref_lon: float
) -> tuple[float, float]:
    """Local tangent-plane conversion from runway meters (east, north) to WGS84 lat/lon."""
    lat = ref_lat + (y_m / 111_320.0)
    lon = ref_lon + (x_m / (111_320.0 * max(0.01, math.cos(math.radians(ref_lat)))))
    return lat, lon


def correlate_track_with_adsb(
    track_lat: float,
    track_lon: float,
    candidates: list[AdsbAircraft],
    max_distance_km: float = 0.5,
) -> AdsbAircraft | None:
    """Attach the nearest ADS-B target inside the horizontal gate to a calibrated CV track."""
    best: AdsbAircraft | None = None
    best_dist = max_distance_km
    for ac in candidates:
        d = haversine_km(track_lat, track_lon, ac.lat, ac.lon)
        if d <= best_dist:
            best_dist = d
            best = ac
    return best


def parse_dump1090_payload(payload: dict[str, Any], ref_lat: float, ref_lon: float, radius_km: float) -> list[AdsbAircraft]:
    out: list[AdsbAircraft] = []
    for row in payload.get("aircraft", []):
        lat = row.get("lat")
        lon = row.get("lon")
        if lat is None or lon is None:
            continue
        dist = haversine_km(ref_lat, ref_lon, float(lat), float(lon))
        if dist > radius_km:
            continue
        alt_raw = row.get("alt_baro")
        alt_ft = float(alt_raw) if isinstance(alt_raw, (int, float)) else None
        out.append(
            AdsbAircraft(
                icao_hex=str(row.get("hex", "")).upper(),
                callsign=str(row.get("flight", "")).strip() or "UNKNOWN",
                lat=float(lat),
                lon=float(lon),
                altitude_ft=alt_ft,
                ground_speed_kt=float(row["gs"]) if isinstance(row.get("gs"), (int, float)) else None,
                heading_deg=float(row["track"]) if isinstance(row.get("track"), (int, float)) else None,
                aircraft_type=str(row.get("t")) if row.get("t") else None,
                distance_km=dist,
            )
        )
    return out


def parse_opensky_payload(payload: dict[str, Any], ref_lat: float, ref_lon: float, radius_km: float) -> list[AdsbAircraft]:
    out: list[AdsbAircraft] = []
    for st in payload.get("states") or []:
        if not isinstance(st, list) or len(st) < 11:
            continue
        lon, lat = st[5], st[6]
        if lon is None or lat is None:
            continue
        dist = haversine_km(ref_lat, ref_lon, float(lat), float(lon))
        if dist > radius_km:
            continue
        vel_ms = st[9]
        alt_m = st[7]
        out.append(
            AdsbAircraft(
                icao_hex=str(st[0] or "").upper(),
                callsign=str(st[1] or "").strip() or "UNKNOWN",
                lat=float(lat),
                lon=float(lon),
                altitude_ft=round(float(alt_m) * 3.28084, 0) if isinstance(alt_m, (int, float)) else None,
                ground_speed_kt=round(float(vel_ms) * 1.94384, 1) if isinstance(vel_ms, (int, float)) else None,
                heading_deg=float(st[10]) if isinstance(st[10], (int, float)) else None,
                distance_km=dist,
            )
        )
    return out


async def fetch_nearby_adsb() -> dict[str, Any]:
    mode = settings.adsb_mode.lower().strip()
    if mode == "disabled":
        return {"enabled": False, "mode": "disabled", "aircraft": []}

    ref_lat, ref_lon, radius = (
        settings.adsb_airport_lat,
        settings.adsb_airport_lon,
        settings.adsb_radius_km,
    )
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            if mode == "dump1090":
                res = await client.get(settings.adsb_dump1090_url)
                res.raise_for_status()
                aircraft = parse_dump1090_payload(res.json(), ref_lat, ref_lon, radius)
                return {
                    "enabled": True,
                    "mode": "dump1090",
                    "aircraft": [a.to_dict() for a in aircraft],
                }
            if mode == "opensky":
                deg_pad = radius / 111.0
                res = await client.get(
                    settings.adsb_opensky_url,
                    params={
                        "lamin": ref_lat - deg_pad,
                        "lamax": ref_lat + deg_pad,
                        "lomin": ref_lon - deg_pad,
                        "lomax": ref_lon + deg_pad,
                    },
                )
                res.raise_for_status()
                aircraft = parse_opensky_payload(res.json(), ref_lat, ref_lon, radius)
                return {
                    "enabled": True,
                    "mode": "opensky",
                    "aircraft": [a.to_dict() for a in aircraft],
                }
    except Exception as exc:
        return {"enabled": True, "mode": mode, "error": str(exc), "aircraft": []}

    return {"enabled": False, "mode": mode, "error": "Unsupported ADSB_MODE", "aircraft": []}
