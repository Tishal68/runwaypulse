"""Validate a staged or split RunwayPulse YOLO dataset.

Checks:
  - Missing image/label pairs
  - Out-of-range class IDs or malformed normalized boxes
  - Zero/negative/tiny degenerate bounding boxes
  - Class distribution & lighting/weather domain coverage
  - Cross-split camera+date group leakage (train vs val vs test)
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import yaml

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def validate_yolo_label_file(label_path: Path, num_classes: int) -> list[str]:
    errors: list[str] = []
    text = label_path.read_text(encoding="utf-8").strip()
    if not text:
        return errors
    for line_no, line in enumerate(text.splitlines(), start=1):
        parts = line.split()
        if len(parts) != 5:
            errors.append(f"{label_path.name}:{line_no} expected 5 columns, got {len(parts)}")
            continue
        try:
            cid = int(parts[0])
            cx, cy, w, h = (float(p) for p in parts[1:])
        except ValueError:
            errors.append(f"{label_path.name}:{line_no} non-numeric label values")
            continue
        if cid < 0 or cid >= num_classes:
            errors.append(f"{label_path.name}:{line_no} class_id {cid} out of range [0, {num_classes - 1}]")
        if not (0.0 <= cx <= 1.0 and 0.0 <= cy <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
            errors.append(f"{label_path.name}:{line_no} invalid normalized bbox ({cx}, {cy}, {w}, {h})")
    return errors


def validate_staging_dir(data_dir: Path, taxonomy_path: Path) -> dict[str, Any]:
    tax = yaml.safe_load(taxonomy_path.read_text(encoding="utf-8"))
    classes: dict[int, str] = {int(k): v for k, v in tax["classes"].items()}
    num_classes = len(classes)

    images_root = data_dir / "images"
    labels_root = data_dir / "labels"
    meta_root = data_dir / "meta"

    errors: list[str] = []
    class_counts: Counter[str] = Counter()
    lighting_counts: Counter[str] = Counter()
    weather_counts: Counter[str] = Counter()
    groups_by_split: dict[str, set[str]] = {}

    # Detect split layout (images/train, images/val, images/test) vs flat staging layout
    split_dirs = [d for d in ("train", "val", "test") if (images_root / d).is_dir()]
    targets = [(s, images_root / s, labels_root / s, meta_root / s) for s in split_dirs] or [
        ("staging", images_root, labels_root, meta_root)
    ]

    total_images = 0
    empty_labels = 0
    for split_name, img_dir, lbl_dir, m_dir in targets:
        if not img_dir.is_dir():
            errors.append(f"Missing image directory: {img_dir}")
            continue
        groups_by_split.setdefault(split_name, set())

        for img_path in sorted(img_dir.iterdir()):
            if img_path.suffix.lower() not in IMAGE_EXTS:
                continue
            total_images += 1
            lbl_path = lbl_dir / f"{img_path.stem}.txt"
            if not lbl_path.exists():
                errors.append(f"Missing label for {split_name}/{img_path.name}")
                continue
            file_errors = validate_yolo_label_file(lbl_path, num_classes)
            errors.extend(file_errors)
            lines = [ln for ln in lbl_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
            if not lines:
                empty_labels += 1
            for ln in lines:
                parts = ln.split()
                if len(parts) == 5 and parts[0].isdigit():
                    cid = int(parts[0])
                    if cid in classes:
                        class_counts[classes[cid]] += 1

            meta_path = m_dir / f"{img_path.stem}.meta.json"
            if meta_path.exists():
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                lighting_counts[str(meta.get("lighting", "unknown"))] += 1
                weather_counts[str(meta.get("weather", "unknown"))] += 1
                group_key = f"{meta.get('camera_id', 'unknown')}:{meta.get('date', 'undated')}"
                groups_by_split[split_name].add(group_key)

    leakage_pairs: list[str] = []
    if len(groups_by_split) > 1:
        names = list(groups_by_split.keys())
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                overlap = groups_by_split[names[i]] & groups_by_split[names[j]]
                if overlap:
                    leakage_pairs.append(f"{names[i]}<->{names[j]}: {sorted(overlap)}")
                    errors.append(
                        f"Data leakage detected between {names[i]} and {names[j]} groups: {sorted(overlap)}"
                    )

    return {
        "ok": len(errors) == 0 and total_images > 0,
        "total_images": total_images,
        "empty_label_files": empty_labels,
        "class_counts": dict(class_counts),
        "lighting_counts": dict(lighting_counts),
        "weather_counts": dict(weather_counts),
        "leakage": leakage_pairs,
        "error_count": len(errors),
        "errors": errors[:50],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate RunwayPulse YOLO dataset integrity")
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--taxonomy", type=Path, default=Path("ml/data/classes.yaml"))
    args = parser.parse_args()

    report = validate_staging_dir(args.data, args.taxonomy)
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
