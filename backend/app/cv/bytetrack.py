"""Pure-NumPy ByteTrack-style multi-object tracker with constant-velocity Kalman prediction.

Implements:
  - Stage 1 association: high-confidence detections (>= high_thresh)
  - Stage 2 association: low-confidence detections (low_thresh .. high_thresh) for occlusion recovery
  - Exact optimal assignment (backtracking for small sets, greedy fallback for large crowds)
  - Occlusion-safe ROT accumulation (freezes ROT when missed_frames > 0)
  - Bidirectional angled TDZ/departure tripwire crossing
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Sequence


@dataclass
class Detection:
    class_name: str  # canonical 6-class taxonomy
    confidence: float
    x: float  # top-left % (0..100)
    y: float
    w: float
    h: float

    @property
    def cx(self) -> float:
        return self.x + self.w / 2.0

    @property
    def cy(self) -> float:
        return self.y + self.h / 2.0


@dataclass
class KalmanBoxState:
    cx: float
    cy: float
    w: float
    h: float
    vx: float = 0.0
    vy: float = 0.0
    initialized_velocity: bool = False

    def predict(self, dt: float) -> tuple[float, float, float, float]:
        return (self.cx + self.vx * dt, self.cy + self.vy * dt, self.w, self.h)

    def update(self, cx: float, cy: float, w: float, h: float, dt: float) -> None:
        if dt > 1e-3:
            raw_vx = (cx - self.cx) / dt
            raw_vy = (cy - self.cy) / dt
            if not self.initialized_velocity:
                self.vx, self.vy = raw_vx, raw_vy
                self.initialized_velocity = True
            else:
                self.vx = 0.35 * self.vx + 0.65 * raw_vx
                self.vy = 0.35 * self.vy + 0.65 * raw_vy
        self.cx, self.cy, self.w, self.h = cx, cy, w, h


@dataclass
class Track:
    track_id: str
    class_name: str
    confidence: float
    kalman: KalmanBoxState
    age_frames: int = 1
    missed_frames: int = 0
    in_roi: bool = False
    rot_sec: float = 0.0
    tripwire_crossed: bool = False
    history: list[tuple[float, float]] = field(default_factory=list)


def box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    ix1, iy1 = max(ax, bx), max(ay, by)
    ix2, iy2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0.0 else 0.0


def point_in_polygon(px: float, py: float, polygon: Sequence[tuple[float, float]]) -> bool:
    if len(polygon) < 3:
        return False
    inside = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi + 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def segments_intersect(
    ax: float, ay: float, bx: float, by: float, cx: float, cy: float, dx: float, dy: float
) -> bool:
    def cross(ux: float, uy: float, vx: float, vy: float) -> float:
        return ux * vy - uy * vx

    d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy)
    d2 = cross(dx - cx, dy - cy, bx - cx, by - cy)
    d3 = cross(bx - ax, by - ay, cx - ax, cy - ay)
    d4 = cross(bx - ax, by - ay, dx - ax, dy - ay)
    return ((d1 > 0 > d2) or (d1 < 0 < d2)) and ((d3 > 0 > d4) or (d3 < 0 < d4))


class ByteTracker:
    def __init__(
        self,
        high_thresh: float = 0.45,
        low_thresh: float = 0.15,
        match_thresh: float = 0.20,
        max_missed_frames: int = 8,
    ) -> None:
        self.high_thresh = high_thresh
        self.low_thresh = low_thresh
        self.match_thresh = match_thresh
        self.max_missed_frames = max_missed_frames
        self.tracks: list[Track] = []
        self._counters: dict[str, int] = {}

    def _next_id(self, class_name: str) -> str:
        prefix = {
            "aircraft_surface": "AC",
            "aircraft_airborne": "AB",
            "ground_vehicle": "GV",
            "person": "PR",
            "wildlife_bird": "BD",
            "fod_debris": "FOD",
        }.get(class_name, "TRK")
        val = self._counters.get(prefix, 0) + 1
        self._counters[prefix] = val
        return f"{prefix}-{val:02d}"

    def _match(
        self, tracks: list[Track], dets: list[Detection], dt: float
    ) -> tuple[list[tuple[int, int]], list[int], list[int]]:
        if not tracks or not dets:
            return [], list(range(len(tracks))), list(range(len(dets)))

        scores: dict[tuple[int, int], float] = {}
        for ti, tr in enumerate(tracks):
            pcx, pcy, pw, ph = tr.kalman.predict(dt)
            pbox = (pcx - pw / 2.0, pcy - ph / 2.0, pw, ph)
            for di, det in enumerate(dets):
                if tr.class_name != det.class_name and not (
                    tr.class_name.startswith("aircraft") and det.class_name.startswith("aircraft")
                ):
                    continue
                iou = box_iou(pbox, (det.x, det.y, det.w, det.h))
                dist = math.hypot(pcx - det.cx, pcy - det.cy)
                if iou >= self.match_thresh or dist <= 14.0:
                    scores[(ti, di)] = iou * 2.5 + max(0.0, 1.0 - dist / 20.0) * 2.0

        matches: list[tuple[int, int]] = []
        used_t: set[int] = set()
        used_d: set[int] = set()

        if len(tracks) <= 8 and len(dets) <= 8:
            best_score = -1.0
            best_assign: list[tuple[int, int]] = []

            def dfs(ti: int, cur_assign: list[tuple[int, int]], cur_score: float) -> None:
                nonlocal best_score, best_assign
                if ti == len(tracks):
                    if cur_score > best_score:
                        best_score = cur_score
                        best_assign = list(cur_assign)
                    return
                for di in range(len(dets)):
                    if di in used_d or (ti, di) not in scores:
                        continue
                    used_d.add(di)
                    cur_assign.append((ti, di))
                    dfs(ti + 1, cur_assign, cur_score + scores[(ti, di)])
                    cur_assign.pop()
                    used_d.remove(di)
                dfs(ti + 1, cur_assign, cur_score)

            dfs(0, [], 0.0)
            matches = best_assign
            for ti, di in matches:
                used_t.add(ti)
                used_d.add(di)
        else:
            for (ti, di), _ in sorted(scores.items(), key=lambda kv: kv[1], reverse=True):
                if ti in used_t or di in used_d:
                    continue
                used_t.add(ti)
                used_d.add(di)
                matches.append((ti, di))

        unmatched_t = [i for i in range(len(tracks)) if i not in used_t]
        unmatched_d = [i for i in range(len(dets)) if i not in used_d]
        return matches, unmatched_t, unmatched_d

    def update(
        self,
        detections: list[Detection],
        dt_sec: float,
        roi_polygon: Sequence[tuple[float, float]] | None = None,
        tripwire: tuple[float, float, float, float] | None = None,
    ) -> list[Track]:
        dt = max(0.01, min(dt_sec, 2.0))
        high_dets = [d for d in detections if d.confidence >= self.high_thresh]
        low_dets = [d for d in detections if self.low_thresh <= d.confidence < self.high_thresh]

        # Stage 1: match active tracks to high-confidence detections
        m1, rem_t_idx, rem_h_idx = self._match(self.tracks, high_dets, dt)
        matched_updates: list[tuple[Track, Detection]] = [
            (self.tracks[ti], high_dets[di]) for ti, di in m1
        ]

        # Stage 2: recover remaining tracks using low-confidence detections (ByteTrack core idea)
        rem_tracks = [self.tracks[i] for i in rem_t_idx]
        m2, still_unmatched_t, _ = self._match(rem_tracks, low_dets, dt)
        matched_updates.extend((rem_tracks[ti], low_dets[di]) for ti, di in m2)

        updated_tracks: list[Track] = []
        for tr, det in matched_updates:
            prev_cx, prev_cy = tr.kalman.cx, tr.kalman.cy
            tr.kalman.update(det.cx, det.cy, det.w, det.h, dt)
            tr.confidence = det.confidence
            tr.class_name = det.class_name
            tr.age_frames += 1
            tr.missed_frames = 0
            tr.history.append((tr.kalman.cx, tr.kalman.cy))
            if len(tr.history) > 60:
                tr.history.pop(0)

            wheel_y = det.y + det.h * 0.92
            tr.in_roi = (
                tr.class_name != "aircraft_airborne"
                and roi_polygon is not None
                and point_in_polygon(tr.kalman.cx, wheel_y, roi_polygon)
            )
            if tr.in_roi:
                tr.rot_sec = round(tr.rot_sec + dt, 2)
            if tripwire and not tr.tripwire_crossed and tr.in_roi:
                if segments_intersect(prev_cx, prev_cy, tr.kalman.cx, tr.kalman.cy, *tripwire):
                    tr.tripwire_crossed = True
            updated_tracks.append(tr)

        # Coast unmatched tracks WITHOUT inflating ROT
        for idx in still_unmatched_t:
            tr = rem_tracks[idx]
            tr.missed_frames += 1
            if tr.missed_frames <= self.max_missed_frames:
                updated_tracks.append(tr)

        # Spawn new tracks only from unmatched high-confidence detections
        for di in rem_h_idx:
            det = high_dets[di]
            wheel_y = det.y + det.h * 0.92
            in_roi = (
                det.class_name != "aircraft_airborne"
                and roi_polygon is not None
                and point_in_polygon(det.cx, wheel_y, roi_polygon)
            )
            updated_tracks.append(
                Track(
                    track_id=self._next_id(det.class_name),
                    class_name=det.class_name,
                    confidence=det.confidence,
                    kalman=KalmanBoxState(cx=det.cx, cy=det.cy, w=det.w, h=det.h),
                    in_roi=in_roi,
                    rot_sec=round(dt, 2) if in_roi else 0.0,
                    history=[(det.cx, det.cy)],
                )
            )

        self.tracks = updated_tracks
        return list(self.tracks)
