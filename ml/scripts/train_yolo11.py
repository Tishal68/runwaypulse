"""Train YOLO11m on the RunwayPulse 6-class airside dataset (GPU strongly recommended).

Run after validate_dataset.py reports ok=true:
  python ml/scripts/train_yolo11.py --data ml/dataset.yaml --epochs 100 --imgsz 1280 --batch 8
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Train YOLO11m for RunwayPulse airside CV")
    parser.add_argument("--model", default="yolo11m.pt", help="Pretrained checkpoint")
    parser.add_argument("--data", type=Path, default=Path("ml/dataset.yaml"))
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=1280, help="High resolution for distant jets & small FOD")
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="0", help="CUDA device index or 'cpu'")
    parser.add_argument("--project", default="ml/runs")
    parser.add_argument("--name", default="yolo11m_airside")
    args = parser.parse_args()

    if not args.data.exists():
        print(f"ERROR: Dataset manifest not found: {args.data}", file=sys.stderr)
        return 1

    try:
        from ultralytics import YOLO
    except ImportError:
        print("ERROR: Install ultralytics first: pip install -r ml/requirements.txt", file=sys.stderr)
        return 1

    model = YOLO(args.model)
    model.train(
        data=str(args.data),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        project=args.project,
        name=args.name,
        cos_lr=True,
        patience=25,
        # Airside-appropriate augmentations (day/dusk/night/glare/rain robustness)
        hsv_h=0.015,
        hsv_s=0.6,
        hsv_v=0.45,
        degrees=3.0,
        scale=0.5,
        fliplr=0.5,
        mosaic=0.8,
        mixup=0.1,
        close_mosaic=15,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
