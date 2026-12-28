"""Train RT-DETR-l on the RunwayPulse 6-class airside dataset for architecture comparison.

Example (GPU):
  python ml/scripts/train_rtdetr.py --data ml/dataset.yaml --epochs 80 --imgsz 960 --batch 4
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Train RT-DETR-l for RunwayPulse airside CV")
    parser.add_argument("--model", default="rtdetr-l.pt", help="Pretrained checkpoint")
    parser.add_argument("--data", type=Path, default=Path("ml/dataset.yaml"))
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=960)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--device", default="0")
    parser.add_argument("--project", default="ml/runs")
    parser.add_argument("--name", default="rtdetr_l_airside")
    args = parser.parse_args()

    if not args.data.exists():
        print(f"ERROR: Dataset manifest not found: {args.data}", file=sys.stderr)
        return 1

    try:
        from ultralytics import RTDETR
    except ImportError:
        print("ERROR: Install ultralytics first: pip install -r ml/requirements.txt", file=sys.stderr)
        return 1

    model = RTDETR(args.model)
    model.train(
        data=str(args.data),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        project=args.project,
        name=args.name,
        patience=20,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
