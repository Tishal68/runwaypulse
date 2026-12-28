"""Integration tests for FastAPI backend (SQLite in tmpdir, auth, calibration, alerts, flights, CSV, upload, WS, metrics)."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Point database and local storage at a clean temporary directory before importing app
_TMP = tempfile.mkdtemp(prefix="rp_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["LOCAL_STORAGE_DIR"] = f"{_TMP}/storage"
os.environ["SEED_DEMO_DATA"] = "false"
os.environ["API_KEY"] = "test-secret-key"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402

AUTH = {"X-API-Key": "test-secret-key"}


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def test_health_ready_and_metrics(client: TestClient):
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    r = client.get("/api/ready")
    assert r.status_code == 200
    assert r.json()["ready"] is True

    m = client.get("/metrics")
    assert m.status_code == 200
    assert "runwaypulse_http_requests_total" in m.text


def test_auth_blocks_unauthenticated_mutations(client: TestClient):
    res = client.post(
        "/api/flights",
        json={
            "timestampUtc": "12:00:00",
            "trackId": "AC-01",
            "callsign": "TST01",
            "aircraftType": "B738",
            "runway": "RWY 27L",
            "operation": "Landing",
            "rotSec": 42.0,
        },
    )
    assert res.status_code == 401


def test_runway_4point_homography_calibration_persists(client: TestClient):
    res = client.post(
        "/api/runways/RWY 27L/calibrate",
        headers=AUTH,
        json={
            "points": [
                {"image_xy": [100, 420], "world_xy_m": [0, 0]},
                {"image_xy": [900, 420], "world_xy_m": [200, 0]},
                {"image_xy": [980, 520], "world_xy_m": [200, 45]},
                {"image_xy": [20, 520], "world_xy_m": [0, 45]},
            ],
            "ref_lat": 51.47,
            "ref_lon": -0.4543,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["isCalibrated"] is True
    assert body["reprojectionRmseM"] < 0.01
    assert len(body["homographyMatrix"]) == 3


def test_flights_crud_analytics_and_csv_formula_neutralization(client: TestClient):
    # Create one malicious callsign row and one normal row
    client.post(
        "/api/flights",
        headers=AUTH,
        json={
            "id": "t-flt-1",
            "timestampUtc": "12:01:00",
            "trackId": "AC-01",
            "callsign": "=CMD|' /C calc'!A0",
            "aircraftType": "B738",
            "runway": "RWY 27L",
            "operation": "Landing",
            "rotSec": 45.0,
            "source": "backend",
        },
    )
    client.post(
        "/api/flights",
        headers=AUTH,
        json={
            "id": "t-flt-2",
            "timestampUtc": "12:05:00",
            "trackId": "AC-02",
            "callsign": "DAL100",
            "aircraftType": "A321",
            "runway": "RWY 27L",
            "operation": "Takeoff",
            "rotSec": 55.0,
            "source": "backend",
        },
    )

    csv_res = client.get("/api/flights/export.csv")
    assert csv_res.status_code == 200
    assert "'=CMD" in csv_res.text

    summary = client.get("/api/analytics/summary?runway=RWY%2027L&source=backend")
    assert summary.status_code == 200
    data = summary.json()
    assert data["totalMovements"] == 2
    assert data["avgRotSec"] == 50.0
    assert data["slaCompliancePct"] == 50


def test_alert_workflow_dedupe_and_immutable_audit_trail(client: TestClient):
    created = client.post(
        "/api/alerts",
        headers=AUTH,
        json={
            "id": "t-hz-1",
            "timestampUtc": "12:10:00",
            "category": "FOD",
            "title": "Bolt on RWY 27L",
            "severity": "Critical",
            "sector": "RWY 27L · B2",
            "confidence": 0.92,
        },
    )
    assert created.status_code == 201

    # Dedupe blocks immediate duplicate in same sector
    dup = client.post(
        "/api/alerts",
        headers=AUTH,
        json={
            "timestampUtc": "12:10:05",
            "category": "FOD",
            "title": "Duplicate bolt",
            "severity": "Critical",
            "sector": "RWY 27L · B2",
        },
    )
    assert dup.status_code == 409

    # Acknowledge -> Dispatch -> Reject empty resolve -> Resolve with note -> Reject unconfirmed reopen -> Reopen
    r1 = client.patch("/api/alerts/t-hz-1/status", headers=AUTH, json={"nextStatus": "Acknowledged"})
    assert r1.status_code == 200 and r1.json()["status"] == "Acknowledged"

    r2 = client.patch("/api/alerts/t-hz-1/status", headers=AUTH, json={"nextStatus": "Dispatched"})
    assert r2.status_code == 200 and r2.json()["dispatchedUnit"] == "OPS-Unit 1"

    bad_resolve = client.patch("/api/alerts/t-hz-1/status", headers=AUTH, json={"nextStatus": "Resolved", "note": "  "})
    assert bad_resolve.status_code == 400

    ok_resolve = client.patch(
        "/api/alerts/t-hz-1/status",
        headers=AUTH,
        json={"nextStatus": "Resolved", "note": "Swept sector clear"},
    )
    assert ok_resolve.status_code == 200
    assert len(ok_resolve.json()["auditTrail"]) == 4

    bad_reopen = client.patch("/api/alerts/t-hz-1/status", headers=AUTH, json={"nextStatus": "Open"})
    assert bad_reopen.status_code == 400

    ok_reopen = client.patch(
        "/api/alerts/t-hz-1/status",
        headers=AUTH,
        json={"nextStatus": "Open", "confirmReopen": True, "note": "New debris report"},
    )
    assert ok_reopen.status_code == 200
    assert len(ok_reopen.json()["auditTrail"]) == 5


def test_upload_magic_byte_validation_and_stream_503(client: TestClient):
    # Fake executable masquerading as .mp4 must be rejected
    bad = client.post(
        "/api/uploads/video",
        headers=AUTH,
        files={"file": ("evil.mp4", b"MZ\x90\x00not_actually_an_mp4_video", "video/mp4")},
    )
    assert bad.status_code == 400

    # Valid minimal ISO BMFF ftyp header succeeds
    good = client.post(
        "/api/uploads/video",
        headers=AUTH,
        files={"file": ("clip.mp4", b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom", "video/mp4")},
    )
    assert good.status_code == 201
    key = good.json()["key"]
    assert client.get(f"/api/media/{key}").status_code == 200
    assert client.get("/api/media/..%2F..%2Fetc%2Fpasswd").status_code in (400, 404)

    # Stream endpoint returns honest 503 when no RTSP camera worker is connected
    assert client.get("/api/stream/RWY 27L").status_code == 503


def test_websocket_telemetry_broadcast_and_ping(client: TestClient):
    with client.websocket_connect("/ws/telemetry/RWY 27L") as ws:
        ws.send_text("ping")
        assert ws.receive_text() == "pong"

        ing = client.post(
            "/api/telemetry/ingest",
            headers=AUTH,
            json={
                "runway": "RWY 27L",
                "latencyMs": 14.5,
                "fps": 29.8,
                "activeTracks": [],
                "risk": {"level": "CLEAR", "surfaceAircraftCount": 0, "airborneAircraftCount": 0},
            },
        )
        assert ing.status_code == 202
        msg = ws.receive_json()
        assert msg["runway"] == "RWY 27L"
        assert msg["seq"] >= 1
        assert msg["latencyMs"] == 14.5
