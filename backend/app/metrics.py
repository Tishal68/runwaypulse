"""Lightweight Prometheus text exposition metrics collector (no external SDK required)."""

from __future__ import annotations

import threading
from dataclasses import dataclass, field


@dataclass
class MetricsRegistry:
    lock: threading.Lock = field(default_factory=threading.Lock)
    requests_total: int = 0
    telemetry_frames_total: int = 0
    latest_latency_ms: dict[str, float] = field(default_factory=dict)
    latest_fps: dict[str, float] = field(default_factory=dict)
    active_tracks: dict[str, int] = field(default_factory=dict)

    def inc_requests(self) -> None:
        with self.lock:
            self.requests_total += 1

    def record_telemetry(self, runway: str, latency_ms: float, fps: float, tracks: int) -> None:
        with self.lock:
            self.telemetry_frames_total += 1
            self.latest_latency_ms[runway] = latency_ms
            self.latest_fps[runway] = fps
            self.active_tracks[runway] = tracks

    def render_prometheus(self, ws_clients: int, flights_count: int, unresolved_alerts: int) -> str:
        with self.lock:
            lines = [
                "# HELP runwaypulse_http_requests_total Total HTTP requests handled.",
                "# TYPE runwaypulse_http_requests_total counter",
                f"runwaypulse_http_requests_total {self.requests_total}",
                "# HELP runwaypulse_telemetry_frames_total Total telemetry frames ingested.",
                "# TYPE runwaypulse_telemetry_frames_total counter",
                f"runwaypulse_telemetry_frames_total {self.telemetry_frames_total}",
                "# HELP runwaypulse_ws_clients Active WebSocket telemetry subscribers.",
                "# TYPE runwaypulse_ws_clients gauge",
                f"runwaypulse_ws_clients {ws_clients}",
                "# HELP runwaypulse_flights_stored Total flight records persisted.",
                "# TYPE runwaypulse_flights_stored gauge",
                f"runwaypulse_flights_stored {flights_count}",
                "# HELP runwaypulse_alerts_unresolved Current unresolved hazard alerts.",
                "# TYPE runwaypulse_alerts_unresolved gauge",
                f"runwaypulse_alerts_unresolved {unresolved_alerts}",
            ]
            for rwy, lat in sorted(self.latest_latency_ms.items()):
                lines.append(f'runwaypulse_inference_latency_ms{{runway="{rwy}"}} {lat}')
            for rwy, fps in sorted(self.latest_fps.items()):
                lines.append(f'runwaypulse_stream_fps{{runway="{rwy}"}} {fps}')
            for rwy, cnt in sorted(self.active_tracks.items()):
                lines.append(f'runwaypulse_active_tracks{{runway="{rwy}"}} {cnt}')
            return "\n".join(lines) + "\n"


metrics = MetricsRegistry()
