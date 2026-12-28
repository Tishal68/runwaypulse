"""Leak-free group split of staged RunwayPulse YOLO dataset into train/val/test.

Groups frames strictly by `camera_id:date` from `.meta.json` sidecars so frames
from the same camera session NEVER leak across train, val, and test splits.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from collections import defaultdict
from pathlib import Path

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def assign_group_split(group_key: str, train_ratio: float, val_ratio: float, seed: int) -> str:
    digest = hashlib.sha256(f"{seed}:{group_key}".encode("utf-8")).hexdigest()
    bucket = int(digest[:8], 16) / 0xFFFFFFFF
    if bucket < train_ratio:
        return "train"
    if bucket < train_ratio + val_ratio:
        return "val"
    return "test"


def split_dataset(
    src_dir: Path,
    out_dir: Path,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> dict[str, int]:
    images_dir = src_dir / "images"
    labels_dir = src_dir / "labels"
    meta_dir = src_dir / "meta"

    grouped: dict[str, list[Path]] = defaultdict(list)
    for img_path in sorted(images_dir.iterdir()):
        if img_path.suffix.lower() not in IMAGE_EXTS:
            continue
        meta_path = meta_dir / f"{img_path.stem}.meta.json"
        if meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            key = f"{meta.get('camera_id', 'unknown')}:{meta.get('date', 'undated')}"
        else:
            key = f"ungrouped:{img_path.stem}"
        grouped[key].append(img_path)

    counts = {"train": 0, "val": 0, "test": 0}
    for group_key in sorted(grouped.keys()):
        split = assign_group_split(group_key, train_ratio, val_ratio, seed)
        for img_path in grouped[group_key]:
            for sub in ("images", "labels", "meta"):
                (out_dir / sub / split).mkdir(parents=True, exist_ok=True)
            shutil.copy2(img_path, out_dir / "images" / split / img_path.name)
            lbl = labels_dir / f"{img_path.stem}.txt"
            if lbl.exists():
                shutil.copy2(lbl, out_dir / "labels" / split / lbl.name)
            meta = meta_dir / f"{img_path.stem}.meta.json"
            if meta.exists():
                shutil.copy2(meta, out_dir / "meta" / split / meta.name)
            counts[split] += 1

    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description="Leak-free group split for RunwayPulse dataset")
    parser.add_argument("--src", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--train-ratio", type=float, default=0.70)
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    counts = split_dataset(args.src, args.out, args.train_ratio, args.val_ratio, args.seed)
    print(json.dumps(counts, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
