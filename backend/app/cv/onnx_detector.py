"""CPU/GPU ONNX Runtime detector for RunwayPulse YOLO11m weights.

Loads Ultralytics-exported ONNX models (e.g., `ml/weights/best.onnx`) with
letterbox preprocessing, optional SAHI overlapping tiled inference, and
class-aware NMS using only `numpy`, `Pillow`, and `onnxruntime`.
"""

from __future__ import annotations

import ast
import io
import json
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .bytetrack import Detection
from .sahi_detector import class_aware_nms, run_sliced_inference

DEFAULT_CLASS_NAMES: dict[int, str] = {
    0: "aircraft_surface",
    1: "aircraft_airborne",
    2: "ground_vehicle",
    3: "person",
    4: "wildlife_bird",
    5: "fod_debris",
}

COCO_TO_AIRSIDE_CLASSES: dict[str, str] = {
    "airplane": "aircraft_surface",
    "car": "ground_vehicle",
    "bus": "ground_vehicle",
    "truck": "ground_vehicle",
    "person": "person",
    "bird": "wildlife_bird",
}

DEFAULT_WEIGHTS_CANDIDATES = (
    Path("ml/weights/best.onnx"),
    Path("../ml/weights/best.onnx"),
)

DEFAULT_GENERAL_WEIGHTS_CANDIDATES = (
    Path("ml/weights/yolo11s_coco.onnx"),
    Path("../ml/weights/yolo11s_coco.onnx"),
)


@dataclass
class OnnxDetectionResult:
    detections: list[dict[str, Any]]
    latency_ms: float
    image_width: int
    image_height: int
    slices_run: int
    sahi_used: bool
    provider: str
    model_path: str
    filtered_large_fod_count: int = 0


def _parse_names_metadata(raw: str | None) -> dict[int, str]:
    if not raw:
        return dict(DEFAULT_CLASS_NAMES)
    try:
        parsed = ast.literal_eval(raw)
        if isinstance(parsed, dict):
            return {int(k): str(v) for k, v in parsed.items()}
    except (ValueError, SyntaxError):
        pass
    return dict(DEFAULT_CLASS_NAMES)


def _letterbox(
    image: Image.Image,
    target_w: int,
    target_h: int,
    pad_value: int = 114,
) -> tuple[np.ndarray, float, float, float]:
    """Resize preserving aspect ratio and pad to (target_h, target_w)."""
    orig_w, orig_h = image.size
    scale = min(target_w / orig_w, target_h / orig_h)
    new_w = max(1, int(round(orig_w * scale)))
    new_h = max(1, int(round(orig_h * scale)))

    resized = image.resize((new_w, new_h), Image.Resampling.BILINEAR)
    canvas = Image.new("RGB", (target_w, target_h), (pad_value, pad_value, pad_value))
    pad_x = (target_w - new_w) // 2
    pad_y = (target_h - new_h) // 2
    canvas.paste(resized, (pad_x, pad_y))

    arr = np.asarray(canvas, dtype=np.float32) / 255.0
    chw = np.transpose(arr, (2, 0, 1))[np.newaxis, ...]  # [1, 3, H, W]
    return np.ascontiguousarray(chw), scale, float(pad_x), float(pad_y)


def _decode_yolo_output(
    output: np.ndarray,
    orig_w: int,
    orig_h: int,
    scale: float,
    pad_x: float,
    pad_y: float,
    class_names: dict[int, str],
    conf_threshold: float,
) -> list[tuple[float, float, float, float, float, str]]:
    """Decode Ultralytics YOLO11 ONNX output [1, 4+C, N] into (x1, y1, x2, y2, conf, class_name)."""
    preds = np.squeeze(output, axis=0)  # [4+C, N]
    if preds.ndim != 2:
        raise ValueError(f"Unexpected YOLO ONNX output shape: {output.shape}")
    expected_channels = 4 + max(class_names.keys(), default=0) + 1 if class_names else 0
    if expected_channels and preds.shape[0] == expected_channels:
        preds = preds.T  # [N, 4+C]
    elif expected_channels and preds.shape[1] == expected_channels:
        pass  # Already [N, 4+C]
    elif preds.shape[0] < preds.shape[1] and preds.shape[0] >= 5:
        preds = preds.T  # [N, 4+C]

    boxes_xywh = preds[:, :4]
    scores = preds[:, 4:]
    if scores.size == 0:
        return []

    class_ids = np.argmax(scores, axis=1)
    confs = scores[np.arange(scores.shape[0]), class_ids]
    keep = confs >= conf_threshold
    if not np.any(keep):
        return []

    boxes_xywh = boxes_xywh[keep]
    confs = confs[keep]
    class_ids = class_ids[keep]

    cx, cy, bw, bh = boxes_xywh[:, 0], boxes_xywh[:, 1], boxes_xywh[:, 2], boxes_xywh[:, 3]
    x1 = np.clip((cx - bw / 2.0 - pad_x) / scale, 0.0, float(orig_w))
    y1 = np.clip((cy - bh / 2.0 - pad_y) / scale, 0.0, float(orig_h))
    x2 = np.clip((cx + bw / 2.0 - pad_x) / scale, 0.0, float(orig_w))
    y2 = np.clip((cy + bh / 2.0 - pad_y) / scale, 0.0, float(orig_h))

    results: list[tuple[float, float, float, float, float, str]] = []
    for i in range(len(confs)):
        if x2[i] <= x1[i] or y2[i] <= y1[i]:
            continue
        cid = int(class_ids[i])
        cname = class_names.get(cid, f"class_{cid}")
        results.append((float(x1[i]), float(y1[i]), float(x2[i]), float(y2[i]), float(confs[i]), cname))
    return results


def resolve_model_path(configured_path: str) -> Path | None:
    if configured_path:
        p = Path(configured_path)
        return p if p.exists() else None
    repo_root = Path(__file__).resolve().parents[3]
    repo_candidate = repo_root / "ml" / "weights" / "best.onnx"
    if repo_candidate.exists():
        return repo_candidate
    for cand in DEFAULT_WEIGHTS_CANDIDATES:
        if cand.exists():
            return cand
    return None


def resolve_general_model_path(configured_path: str = "") -> Path | None:
    if configured_path:
        p = Path(configured_path)
        return p if p.exists() else None
    repo_root = Path(__file__).resolve().parents[3]
    repo_candidate = repo_root / "ml" / "weights" / "yolo11s_coco.onnx"
    if repo_candidate.exists():
        return repo_candidate
    for cand in DEFAULT_GENERAL_WEIGHTS_CANDIDATES:
        if cand.exists():
            return cand
    return None


def map_coco_class_to_airside(class_name: str) -> str | None:
    """Map relevant COCO class labels into RunwayPulse airside classes."""
    return COCO_TO_AIRSIDE_CLASSES.get(class_name.strip().lower())


def ensure_model_downloaded(model_url: str, target_path: str = "") -> Path | None:
    """Download ONNX weights from an HTTPS URL in cloud deploys if not present locally."""
    url = model_url.strip()
    if not url:
        return resolve_model_path(target_path)
    existing = resolve_model_path(target_path)
    if existing is not None:
        return existing
    if not url.startswith("https://"):
        raise ValueError("MODEL_URL must use https://")

    import httpx

    repo_root = Path(__file__).resolve().parents[3]
    dest = Path(target_path) if target_path else (repo_root / "ml" / "weights" / "best.onnx")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".onnx.tmp")
    with httpx.stream("GET", url, follow_redirects=True, timeout=120.0) as resp:
        resp.raise_for_status()
        with tmp.open("wb") as fh:
            for chunk in resp.iter_bytes():
                if chunk:
                    fh.write(chunk)
    tmp.replace(dest)
    return dest


class OnnxYoloDetector:
    """Lazy-loading, thread-safe ONNX Runtime detector supporting custom + general ensemble."""

    def __init__(self, configured_path: str = "", general_model_path: str = "") -> None:
        self._configured_path = configured_path
        self._configured_general_path = general_model_path
        self._lock = threading.Lock()
        self._session: Any = None
        self._model_path: Path | None = None
        self._input_name: str = "images"
        self._input_h: int = 640
        self._input_w: int = 640
        self._class_names: dict[int, str] = dict(DEFAULT_CLASS_NAMES)
        self._provider: str = ""
        self._general_session: Any = None
        self._general_model_path: Path | None = None
        self._general_input_name: str = "images"
        self._general_input_h: int = 480
        self._general_input_w: int = 640
        self._general_class_names: dict[int, str] = {}
        self._load_error: str | None = None
        self._last_latency_ms: float | None = None

    @staticmethod
    def _open_ort_session(model_path: Path) -> tuple[Any, str, int, int, dict[int, str], str]:
        import onnxruntime as ort

        available = ort.get_available_providers()
        preferred = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in available]
        if not preferred:
            preferred = available

        session = ort.InferenceSession(str(model_path), providers=preferred)
        inp = session.get_inputs()[0]
        shape = inp.shape
        in_h = int(shape[2]) if len(shape) >= 4 and isinstance(shape[2], int) else 640
        in_w = int(shape[3]) if len(shape) >= 4 and isinstance(shape[3], int) else 640
        meta = session.get_modelmeta().custom_metadata_map or {}
        class_names = _parse_names_metadata(meta.get("names"))
        provider = session.get_providers()[0] if session.get_providers() else "unknown"
        return session, inp.name, in_w, in_h, class_names, provider

    def _ensure_loaded(self) -> Any:
        if self._session is not None:
            return self._session
        with self._lock:
            if self._session is not None:
                return self._session
            model_path = resolve_model_path(self._configured_path)
            if model_path is None:
                self._load_error = "ONNX model weights not found. Place best.onnx at ml/weights/best.onnx or set MODEL_PATH."
                return None
            try:
                (
                    session,
                    inp_name,
                    in_w,
                    in_h,
                    class_names,
                    provider,
                ) = self._open_ort_session(model_path)
            except Exception as exc:  # pragma: no cover - defensive runtime guard
                self._load_error = f"Failed to load ONNX model: {exc}"
                return None

            self._session = session
            self._model_path = model_path
            self._input_name = inp_name
            self._input_h = in_h
            self._input_w = in_w
            self._class_names = class_names
            self._provider = provider
            self._load_error = None

            # Auto-attach general airside YOLO11s COCO weights when using default runtime config
            general_path = (
                resolve_general_model_path(self._configured_general_path)
                if (not self._configured_path or self._configured_general_path)
                else None
            )
            if general_path is not None and general_path.resolve() != model_path.resolve():
                try:
                    (
                        g_sess,
                        g_inp,
                        g_w,
                        g_h,
                        g_names,
                        _,
                    ) = self._open_ort_session(general_path)
                    self._general_session = g_sess
                    self._general_model_path = general_path
                    self._general_input_name = g_inp
                    self._general_input_w = g_w
                    self._general_input_h = g_h
                    self._general_class_names = g_names
                except Exception:
                    self._general_session = None

            return session

    def get_eval_report(self) -> dict[str, Any] | None:
        model_path = self._model_path or resolve_model_path(self._configured_path)
        if model_path is None:
            return None
        report_path = model_path.parent / "eval_report.json"
        if not report_path.exists():
            return None
        try:
            return json.loads(report_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def get_status(self) -> dict[str, Any]:
        session = self._ensure_loaded()
        model_path = self._model_path or resolve_model_path(self._configured_path)
        ensemble_active = self._general_session is not None
        scope = (
            "Ensemble active: Custom Phase 2 YOLO11m ground-ops weights (best.onnx) paired "
            "with COCO YOLO11s general airside detector (yolo11s_coco.onnx) for runway "
            "aircraft, vehicles, personnel, and birds."
            if ensemble_active
            else (
                "Active weights (best.onnx) are Phase 2 YOLO11m trained on Airport Ground "
                "Operations (4,054 images / 29,421 boxes) for 'aircraft_surface', "
                "'ground_vehicle', and 'person'. Place yolo11s_coco.onnx in ml/weights/ "
                "for general runway corridor aircraft/wildlife coverage."
            )
        )
        return {
            "loaded": session is not None,
            "modelPath": str(model_path) if model_path else None,
            "provider": self._provider or None,
            "inputSize": [self._input_w, self._input_h],
            "classes": self._class_names,
            "ensembleLoaded": ensemble_active,
            "ensembleModelPath": str(self._general_model_path) if self._general_model_path else None,
            "lastLatencyMs": round(self._last_latency_ms, 2) if self._last_latency_ms is not None else None,
            "error": self._load_error,
            "evalReport": self.get_eval_report(),
            "scopeNote": scope,
        }

    def _infer_pil(self, image: Image.Image, conf_threshold: float) -> list[tuple[float, float, float, float, float, str]]:
        session = self._ensure_loaded()
        if session is None:
            raise RuntimeError(self._load_error or "ONNX model is not loaded.")

        tensor, scale, pad_x, pad_y = _letterbox(image, self._input_w, self._input_h)
        outputs = session.run(None, {self._input_name: tensor})
        results = _decode_yolo_output(
            outputs[0],
            image.width,
            image.height,
            scale,
            pad_x,
            pad_y,
            self._class_names,
            conf_threshold,
        )

        if self._general_session is not None:
            g_tensor, g_scale, g_px, g_py = _letterbox(
                image, self._general_input_w, self._general_input_h
            )
            g_out = self._general_session.run(None, {self._general_input_name: g_tensor})
            raw_general = _decode_yolo_output(
                g_out[0],
                image.width,
                image.height,
                g_scale,
                g_px,
                g_py,
                self._general_class_names,
                conf_threshold,
            )
            for x1, y1, x2, y2, conf, cname in raw_general:
                mapped = map_coco_class_to_airside(cname)
                if mapped is not None:
                    results.append((x1, y1, x2, y2, conf, mapped))

        return results

    def detect_image_bytes(
        self,
        image_bytes: bytes,
        conf_threshold: float = 0.25,
        nms_iou: float = 0.45,
        enable_sahi: bool = True,
        slice_size: int = 640,
        overlap_ratio: float = 0.2,
        max_fod_area_pct: float = 25.0,
    ) -> OnnxDetectionResult:
        with Image.open(io.BytesIO(image_bytes)) as raw_img:
            image = raw_img.convert("RGB")
        return self.detect_pil_image(
            image,
            conf_threshold=conf_threshold,
            nms_iou=nms_iou,
            enable_sahi=enable_sahi,
            slice_size=slice_size,
            overlap_ratio=overlap_ratio,
            max_fod_area_pct=max_fod_area_pct,
        )

    def detect_pil_image(
        self,
        image: Image.Image,
        conf_threshold: float = 0.25,
        nms_iou: float = 0.45,
        enable_sahi: bool = True,
        slice_size: int = 640,
        overlap_ratio: float = 0.2,
        max_fod_area_pct: float = 25.0,
    ) -> OnnxDetectionResult:
        session = self._ensure_loaded()
        if session is None:
            raise RuntimeError(self._load_error or "ONNX model is not loaded.")

        t0 = time.perf_counter()
        use_sahi = enable_sahi and (image.width > slice_size or image.height > slice_size)
        slices_run = 0
        filtered_large_fod = 0

        def _filter_oversized_fod(
            raw_list: list[tuple[float, float, float, float, float, str]],
            tile_w: int,
            tile_h: int,
        ) -> list[tuple[float, float, float, float, float, str]]:
            nonlocal filtered_large_fod
            if max_fod_area_pct <= 0 or max_fod_area_pct >= 100.0:
                return raw_list
            tile_area = float(max(1, tile_w * tile_h))
            kept: list[tuple[float, float, float, float, float, str]] = []
            for item in raw_list:
                x1, y1, x2, y2, _, cls_name = item
                if cls_name == "fod_debris":
                    area_pct = (((x2 - x1) * (y2 - y1)) / tile_area) * 100.0
                    if area_pct > max_fod_area_pct:
                        filtered_large_fod += 1
                        continue
                kept.append(item)
            return kept

        if use_sahi:
            def _tile_fn(sl: tuple[int, int, int, int]):
                nonlocal slices_run
                slices_run += 1
                sx1, sy1, sx2, sy2 = sl
                crop = image.crop((sx1, sy1, sx2, sy2))
                return _filter_oversized_fod(
                    self._infer_pil(crop, conf_threshold),
                    crop.width,
                    crop.height,
                )

            merged = run_sliced_inference(
                image.width,
                image.height,
                _tile_fn,
                slice_size=slice_size,
                overlap_ratio=overlap_ratio,
                nms_iou=nms_iou,
            )
        else:
            slices_run = 1
            raw_dets = _filter_oversized_fod(
                self._infer_pil(image, conf_threshold),
                image.width,
                image.height,
            )
            norm_dets = [
                Detection(
                    class_name=cls_name,
                    confidence=conf,
                    x=(x1 / image.width) * 100.0,
                    y=(y1 / image.height) * 100.0,
                    w=((x2 - x1) / image.width) * 100.0,
                    h=((y2 - y1) / image.height) * 100.0,
                )
                for x1, y1, x2, y2, conf, cls_name in raw_dets
            ]
            merged = class_aware_nms(norm_dets, iou_threshold=nms_iou)

        latency_ms = (time.perf_counter() - t0) * 1000.0
        self._last_latency_ms = latency_ms

        payload_dets = [
            {
                "className": d.class_name,
                "confidence": round(d.confidence, 4),
                "bboxPct": {
                    "x": round(d.x, 2),
                    "y": round(d.y, 2),
                    "w": round(d.w, 2),
                    "h": round(d.h, 2),
                },
                "bboxPx": {
                    "x1": round((d.x / 100.0) * image.width, 1),
                    "y1": round((d.y / 100.0) * image.height, 1),
                    "x2": round(((d.x + d.w) / 100.0) * image.width, 1),
                    "y2": round(((d.y + d.h) / 100.0) * image.height, 1),
                },
            }
            for d in merged
        ]

        return OnnxDetectionResult(
            detections=payload_dets,
            latency_ms=round(latency_ms, 2),
            image_width=image.width,
            image_height=image.height,
            slices_run=slices_run,
            sahi_used=use_sahi,
            provider=self._provider,
            model_path=str(self._model_path) if self._model_path else "",
            filtered_large_fod_count=filtered_large_fod,
        )
