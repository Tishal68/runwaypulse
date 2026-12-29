"""Evaluate trained RunwayPulse detector (with optional SAHI slicing for small FOD).

Checks hard engineering acceptance gates:
  - mAP@50 >= 0.90 (aircraft classes)
  - FOD recall >= 0.90
  - Latency p95 <= 80 ms per frame
Writes a JSON report card with pass/fail gates (never fabricates metrics).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any


ACCEPTANCE_GATES = {
    "min_map50": 0.90,
    "min_fod_recall": 0.90,
    "max_latency_p95_ms": 80.0,
}


def compute_latency_percentiles(samples_ms: list[float]) -> dict[str, float]:
    if not samples_ms:
        return {"p50_ms": 0.0, "p95_ms": 0.0, "p99_ms": 0.0}
    ordered = sorted(samples_ms)
    n = len(ordered)

    def pct(p: float) -> float:
        pos = p * (n - 1)
        lo = int(pos)
        hi = min(n - 1, lo + 1)
        return round(ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo), 2)

    return {"p50_ms": pct(0.50), "p95_ms": pct(0.95), "p99_ms": pct(0.99)}


def extract_class_recall(metrics: Any, class_name: str) -> float | None:
    """Look up recall for `class_name` via `metrics.box.ap_class_index` (not raw class id)."""
    names = getattr(metrics, "names", None) or {}
    target_id = next((idx for idx, n in names.items() if n == class_name), None)
    if target_id is None:
        return None
    box = getattr(metrics, "box", None)
    if box is None:
        return None
    recalls = list(getattr(box, "r", []) or [])
    ap_class_index = getattr(box, "ap_class_index", None)
    if ap_class_index is not None:
        ap_indices = [int(i) for i in list(ap_class_index)]
        if target_id in ap_indices:
            pos = ap_indices.index(target_id)
            if pos < len(recalls):
                return float(recalls[pos])
        return None
    return float(recalls[target_id]) if target_id < len(recalls) else None


def evaluate_gates(map50: float, fod_recall: float | None, latency_p95_ms: float) -> dict[str, Any]:
    checks = {
        "map50_ok": map50 >= ACCEPTANCE_GATES["min_map50"],
        "fod_recall_ok": (fod_recall is not None and fod_recall >= ACCEPTANCE_GATES["min_fod_recall"]),
        "latency_p95_ok": 0.0 < latency_p95_ms <= ACCEPTANCE_GATES["max_latency_p95_ms"],
    }
    return {"gates": ACCEPTANCE_GATES, "checks": checks, "all_passed": all(checks.values())}


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate RunwayPulse weights with optional SAHI slicing")
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--data", type=Path, default=Path("ml/dataset.yaml"))
    parser.add_argument("--split", choices=["val", "test"], default="test")
    parser.add_argument("--imgsz", type=int, default=1280)
    parser.add_argument("--sahi-sample-dir", type=Path, default=None, help="Optional dir to benchmark SAHI latency")
    parser.add_argument("--slice-size", type=int, default=640)
    parser.add_argument("--overlap", type=float, default=0.2)
    parser.add_argument("--out", type=Path, default=Path("ml/runs/eval_report.json"))
    args = parser.parse_args()

    if not args.weights.exists() or not args.data.exists():
        print("ERROR: weights or dataset manifest not found.", file=sys.stderr)
        return 1

    try:
        from ultralytics import YOLO
    except ImportError:
        print("ERROR: Install ultralytics first: pip install -r ml/requirements.txt", file=sys.stderr)
        return 1

    model = YOLO(str(args.weights))
    metrics = model.val(data=str(args.data), split=args.split, imgsz=args.imgsz)

    map50 = float(metrics.box.map50)
    map50_95 = float(metrics.box.map)
    fod_recall = extract_class_recall(metrics, "fod_debris")

    latencies: list[float] = []
    if args.sahi_sample_dir and args.sahi_sample_dir.is_dir():
        from sahi import AutoDetectionModel
        from sahi.predict import get_sliced_prediction

        det_model = AutoDetectionModel.from_pretrained(
            model_type="ultralytics",
            model_path=str(args.weights),
            confidence_threshold=0.25,
            device="cuda:0",
        )
        for img_path in sorted(args.sahi_sample_dir.glob("*.jpg"))[:25]:
            t0 = time.perf_counter()
            get_sliced_prediction(
                str(img_path),
                det_model,
                slice_height=args.slice_size,
                slice_width=args.slice_size,
                overlap_height_ratio=args.overlap,
                overlap_width_ratio=args.overlap,
            )
            latencies.append((time.perf_counter() - t0) * 1000.0)

    lat_summary = compute_latency_percentiles(latencies)
    report = {
        "weights": str(args.weights),
        "split": args.split,
        "map50": round(map50, 4),
        "map50_95": round(map50_95, 4),
        "fod_recall": round(fod_recall, 4) if fod_recall is not None else None,
        "latency": lat_summary,
        "acceptance": evaluate_gates(map50, fod_recall, lat_summary["p95_ms"]),
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["acceptance"]["all_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
