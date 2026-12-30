"""Integration tests for RunwayPulse YOLO11m ONNX detector & FastAPI endpoints."""

from __future__ import annotations

import io
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.cv.onnx_detector import _decode_yolo_output, resolve_model_path  # noqa: E402
from app.main import app  # noqa: E402


def test_decode_yolo_output_unletterboxes_and_filters():
    # Shape [1, 10, 2]: 4 box coords + 6 classes
    out = np.zeros((1, 10, 2), dtype=np.float32)
    # Candidate 0: high-conf fod_debris (class 5) centered at (320, 320), 64x48
    out[0, 0:4, 0] = [320.0, 320.0, 64.0, 48.0]
    out[0, 4 + 5, 0] = 0.88
    # Candidate 1: low-conf noise
    out[0, 0:4, 1] = [100.0, 100.0, 20.0, 20.0]
    out[0, 4 + 0, 1] = 0.12

    dets = _decode_yolo_output(
        out,
        orig_w=640,
        orig_h=480,
        scale=1.0,
        pad_x=0.0,
        pad_y=80.0,
        class_names={0: "aircraft_surface", 5: "fod_debris"},
        conf_threshold=0.25,
    )
    assert len(dets) == 1
    x1, y1, x2, y2, conf, cls_name = dets[0]
    assert cls_name == "fod_debris"
    assert round(conf, 2) == 0.88
    assert (round(x1), round(y1), round(x2), round(y2)) == (288, 216, 352, 264)


def test_model_status_and_detect_image_rejects_bad_upload():
    client = TestClient(app)
    resp = client.get("/api/model/status")
    assert resp.status_code == 200
    body = resp.json()
    assert "loaded" in body
    assert "classes" in body
    assert "scopeNote" in body

    bad = client.post(
        "/api/detect/image",
        files={"file": ("not_an_image.txt", b"hello world", "text/plain")},
    )
    assert bad.status_code == 400


@pytest.mark.skipif(resolve_model_path("") is None, reason="best.onnx not present locally")
def test_live_onnx_inference_on_real_image():
    client = TestClient(app)
    status_resp = client.get("/api/model/status")
    assert status_resp.status_code == 200
    s = status_resp.json()
    assert s["loaded"] is True
    assert s["provider"] is not None
    assert s["inputSize"] == [640, 640]
    assert "aircraft_surface" in s["classes"].values()

    sample_path = Path(__file__).resolve().parents[2] / "src" / "assets" / "images" / "fod-debris-scan.jpg"
    if sample_path.exists():
        img_bytes = sample_path.read_bytes()
        fname = sample_path.name
        ctype = "image/jpeg"
    else:
        buf = io.BytesIO()
        Image.new("RGB", (640, 480), color=(120, 120, 120)).save(buf, format="JPEG")
        img_bytes = buf.getvalue()
        fname = "synthetic.jpg"
        ctype = "image/jpeg"

    det_resp = client.post(
        "/api/detect/image?conf=0.25&sahi=false&max_fod_area_pct=25",
        files={"file": (fname, img_bytes, ctype)},
    )
    assert det_resp.status_code == 200
    d = det_resp.json()
    assert d["source"] == "BACKEND_ONNX"
    assert d["latencyMs"] > 0
    assert d["slicesRun"] == 1
    assert isinstance(d["detections"], list)
    assert isinstance(d["filteredLargeFodCount"], int)
    for item in d["detections"]:
        if item["className"] == "fod_debris":
            assert item["bboxPct"]["w"] * item["bboxPct"]["h"] <= 2500.0 + 1.0


def test_oversized_fod_filter_drops_full_frame_false_positive(monkeypatch):
    from app.cv.onnx_detector import OnnxYoloDetector

    det = OnnxYoloDetector()
    det._session = object()  # bypass lazy load
    det._provider = "CPUExecutionProvider"

    def _fake_infer(_img, _conf):
        return [
            (0.0, 0.0, 640.0, 480.0, 0.73, "fod_debris"),      # 100% area -> MUST filter
            (100.0, 100.0, 120.0, 120.0, 0.81, "fod_debris"),  # 0.13% area -> KEEP
            (50.0, 50.0, 550.0, 400.0, 0.92, "aircraft_surface"),  # large aircraft -> KEEP
        ]

    monkeypatch.setattr(det, "_infer_pil", _fake_infer)
    img = Image.new("RGB", (640, 480), color=(120, 120, 120))
    res = det.detect_pil_image(img, enable_sahi=False, max_fod_area_pct=25.0)
    assert res.filtered_large_fod_count == 1
    classes = [d["className"] for d in res.detections]
    assert classes == ["aircraft_surface", "fod_debris"]


def test_ensure_model_downloaded_requires_https(tmp_path):
    from app.cv.onnx_detector import ensure_model_downloaded

    missing = tmp_path / "missing.onnx"
    with pytest.raises(ValueError, match="https://"):
        ensure_model_downloaded("http://example.com/model.onnx", str(missing))


def test_cors_allows_ai_studio_origin():
    client = TestClient(app)
    resp = client.options(
        "/health",
        headers={
            "Origin": "https://runwaypulse.ai.studio",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://runwaypulse.ai.studio"


def test_cors_allows_ai_studio_preview_and_private_network_preflight():
    client = TestClient(app)
    origin = "https://preview-abc123.scf.usercontent.goog"
    resp = client.options(
        "/health",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == origin
    assert resp.headers.get("access-control-allow-private-network") == "true"
