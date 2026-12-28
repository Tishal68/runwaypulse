"""Export a trained Ultralytics checkpoint (.pt) to ONNX (opset 17) and optionally TensorRT (.engine).

Gracefully skips TensorRT when CUDA/TensorRT is unavailable on the host machine.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Export RunwayPulse detector weights")
    parser.add_argument("--weights", type=Path, required=True, help="Path to trained best.pt")
    parser.add_argument("--imgsz", type=int, default=1280)
    parser.add_argument("--opset", type=int, default=17)
    parser.add_argument("--formats", nargs="+", choices=["onnx", "engine"], default=["onnx"])
    parser.add_argument("--half", action="store_true", help="FP16 export (recommended for TensorRT)")
    args = parser.parse_args()

    if not args.weights.exists():
        print(f"ERROR: Checkpoint not found: {args.weights}", file=sys.stderr)
        return 1

    try:
        from ultralytics import YOLO
    except ImportError:
        print("ERROR: Install ultralytics first: pip install -r ml/requirements.txt", file=sys.stderr)
        return 1

    model = YOLO(str(args.weights))
    exported: dict[str, str] = {}

    if "onnx" in args.formats:
        onnx_path = model.export(
            format="onnx",
            imgsz=args.imgsz,
            opset=args.opset,
            simplify=True,
            dynamic=False,
        )
        exported["onnx"] = str(onnx_path)

    if "engine" in args.formats:
        try:
            import torch

            if not torch.cuda.is_available():
                exported["engine"] = "SKIPPED (CUDA GPU not available on this host)"
            else:
                engine_path = model.export(
                    format="engine",
                    imgsz=args.imgsz,
                    half=args.half,
                    simplify=True,
                    workspace=4,
                )
                exported["engine"] = str(engine_path)
        except Exception as exc:
            exported["engine"] = f"SKIPPED ({exc})"

    print(json.dumps({"weights": str(args.weights), "exports": exported}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
