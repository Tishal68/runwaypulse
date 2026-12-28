"""Unit tests for Homography calibration, ByteTrack, SAHI tiling, and camera health diagnostics."""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.adsb import AdsbAircraft, correlate_track_with_adsb, local_meters_to_latlon, parse_dump1090_payload, parse_opensky_payload
from app.cv.bytetrack import ByteTracker, Detection
from app.cv.camera_health import evaluate_camera_frame
from app.cv.homography import project_point, solve_homography, speed_knots_from_meters
from app.cv.sahi_detector import generate_slices, run_sliced_inference


def test_homography_exact_projective_roundtrip_and_speed():
    # Known projective perspective mapping: rectangle of 200m x 45m runway segment
    image_pts = [(100.0, 420.0), (900.0, 420.0), (980.0, 520.0), (20.0, 520.0)]
    world_pts = [(0.0, 0.0), (200.0, 0.0), (200.0, 45.0), (0.0, 45.0)]
    matrix, rmse = solve_homography(image_pts, world_pts)
    assert rmse < 1e-3

    # Verify midpoint on near threshold edge maps accurately to (100, 45)
    wx, wy = project_point(matrix, 500.0, 520.0)
    assert abs(wx - 100.0) < 0.5
    assert abs(wy - 45.0) < 0.5

    # Speed check: 50 m/s == 97.19 kt
    assert abs(speed_knots_from_meters((0, 0), (50, 0), 1.0) - 97.2) < 0.1


def test_homography_rejects_collinear_points():
    with pytest.raises(ValueError, match="collinear"):
        solve_homography([(0, 0), (1, 1), (2, 2), (3, 3)], [(0, 0), (10, 0), (20, 0), (30, 0)])


def test_bytetrack_two_stage_recovery_and_occlusion_safe_rot():
    roi = [(5, 50), (95, 50), (95, 90), (5, 90)]
    tripwire = (52.0, 50.0, 50.0, 90.0)
    tracker = ByteTracker(high_thresh=0.5, low_thresh=0.15, max_missed_frames=5)

    # Frame 1: high-confidence aircraft just right of tripwire (cx=62)
    t1 = tracker.update([Detection("aircraft_surface", 0.90, 56, 60, 12, 10)], 0.5, roi, tripwire)
    assert len(t1) == 1
    tid = t1[0].track_id
    assert t1[0].rot_sec == 0.5

    # Frame 2: low-confidence detection (0.28) crossing tripwire (cx=50) — ByteTrack recovers SAME ID!
    t2 = tracker.update([Detection("aircraft_surface", 0.28, 44, 60, 12, 10)], 0.5, roi, tripwire)
    assert len(t2) == 1
    assert t2[0].track_id == tid
    assert t2[0].tripwire_crossed is True
    assert t2[0].rot_sec == 1.0

    # Frame 3: total occlusion (0 detections) — ROT MUST stay frozen at 1.0s!
    t3 = tracker.update([], 1.0, roi, tripwire)
    assert len(t3) == 1
    assert t3[0].missed_frames == 1
    assert t3[0].rot_sec == 1.0


def test_bytetrack_avoids_crossing_id_swap():
    tracker = ByteTracker(high_thresh=0.5, low_thresh=0.15)
    tracker.update(
        [
            Detection("aircraft_surface", 0.9, 20, 60, 10, 8),
            Detection("aircraft_surface", 0.9, 55, 60, 10, 8),
        ],
        0.5,
    )
    tracker.update(
        [
            Detection("aircraft_surface", 0.9, 30, 60, 10, 8),
            Detection("aircraft_surface", 0.9, 45, 60, 10, 8),
        ],
        0.5,
    )
    t3 = tracker.update(
        [
            Detection("aircraft_surface", 0.9, 40, 60, 10, 8),
            Detection("aircraft_surface", 0.9, 35, 60, 10, 8),
        ],
        0.5,
    )
    ac1 = next(t for t in t3 if t.track_id == "AC-01")
    ac2 = next(t for t in t3 if t.track_id == "AC-02")
    assert ac1.kalman.cx > ac2.kalman.cx


def test_sahi_tiling_covers_frame_and_merges_overlap_duplicates():
    slices = generate_slices(1920, 1080, slice_size=640, overlap_ratio=0.2)
    assert slices[0][:2] == (0, 0)
    assert slices[-1][2:] == (1920, 1080)

    # Same tiny FOD bolt spotted in two overlapping tiles merges into 1 detection after NMS
    def fake_tile_infer(sl):
        sx1, sy1, sx2, sy2 = sl
        if sx1 <= 520 <= sx2 and sy1 <= 300 <= sy2:
            conf = 0.88 if sx1 == 0 else 0.72
            return [(512 - sx1, 292 - sy1, 528 - sx1, 308 - sy1, conf, "fod_debris")]
        return []

    dets = run_sliced_inference(1920, 1080, fake_tile_infer, slice_size=640, overlap_ratio=0.25, nms_iou=0.4)
    assert len(dets) == 1
    assert dets[0].class_name == "fod_debris"
    assert math.isclose(dets[0].confidence, 0.88)


def test_camera_health_detects_frozen_blur_dark_and_healthy_frames():
    rng = np.random.default_rng(7)
    healthy = rng.integers(80, 180, size=(120, 160), dtype=np.uint8)
    healthy_prev = np.clip(healthy.astype(np.int16) + 12, 0, 255).astype(np.uint8)
    rep_ok = evaluate_camera_frame(healthy, healthy_prev)
    assert rep_ok.ok is True

    rep_frozen = evaluate_camera_frame(healthy, healthy)
    assert rep_frozen.frozen is True
    assert rep_frozen.ok is False

    flat_blur = np.full((120, 160), 120, dtype=np.uint8)
    rep_blur = evaluate_camera_frame(flat_blur)
    assert rep_blur.blurred is True

    dark = np.full((120, 160), 5, dtype=np.uint8)
    rep_dark = evaluate_camera_frame(dark)
    assert rep_dark.low_light is True


def test_adsb_parsing_and_correlation():
    d1090 = {
        "aircraft": [
            {"hex": "400abc", "flight": "BAW178 ", "lat": 51.4702, "lon": -0.4545, "alt_baro": 0, "gs": 142, "track": 271, "t": "B77W"},
            {"hex": "999zzz", "flight": "FAR999", "lat": 53.0, "lon": -0.45, "alt_baro": 30000},
        ]
    }
    parsed = parse_dump1090_payload(d1090, 51.4700, -0.4543, radius_km=5.0)
    assert len(parsed) == 1
    assert parsed[0].callsign == "BAW178"

    lat, lon = local_meters_to_latlon(10.0, 20.0, 51.4700, -0.4543)
    match = correlate_track_with_adsb(lat, lon, parsed, max_distance_km=0.2)
    assert match is not None and match.icao_hex == "400ABC"

    opensky = {
        "states": [
            ["a1b2c3", "AAL204  ", "US", 0, 0, -0.4540, 51.4701, 100.0, False, 70.0, 270.0],
        ]
    }
    os_parsed = parse_opensky_payload(opensky, 51.4700, -0.4543, radius_km=5.0)
    assert len(os_parsed) == 1
    assert os_parsed[0].callsign == "AAL204"
    assert correlate_track_with_adsb(0.0, 0.0, os_parsed, max_distance_km=1.0) is None
