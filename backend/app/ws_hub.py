"""WebSocket telemetry broadcast hub scoped by runway (with wildcard '*' channel)."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class TelemetryHub:
    def __init__(self) -> None:
        self._channels: dict[str, set[WebSocket]] = defaultdict(set)
        self._seq: int = 0
        self._lock = asyncio.Lock()

    @property
    def client_count(self) -> int:
        return sum(len(s) for s in self._channels.values())

    async def connect(self, runway_id: str, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._channels[runway_id].add(ws)

    async def disconnect(self, runway_id: str, ws: WebSocket) -> None:
        async with self._lock:
            self._channels[runway_id].discard(ws)

    async def broadcast(self, runway_id: str, payload: dict[str, Any]) -> None:
        async with self._lock:
            self._seq += 1
            enriched = {**payload, "seq": self._seq, "runway": runway_id}
            targets = list(self._channels.get(runway_id, set()) | self._channels.get("*", set()))

        stale: list[tuple[str, WebSocket]] = []
        for ws in targets:
            try:
                await ws.send_json(enriched)
            except Exception:
                for ch, conns in self._channels.items():
                    if ws in conns:
                        stale.append((ch, ws))

        if stale:
            async with self._lock:
                for ch, ws in stale:
                    self._channels[ch].discard(ws)


hub = TelemetryHub()
