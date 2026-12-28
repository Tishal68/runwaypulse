"""Convert Pascal VOC XML (e.g. FOD-A) or COCO JSON annotations into RunwayPulse YOLO format.

Emits normalized YOLO `.txt` labels plus optional `.meta.json` sidecar carrying
camera_id, date, lighting (day/dusk/night), and weather (clear/rain/fog/glare)
so downstream splitting prevents camera/day data leakage.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import yaml


def load_taxonomy(taxonomy_path: Path) -> tuple[dict[str, int], dict[str, int]]:
    data = yaml.safe_load(taxonomy_path.read_text(encoding="utf-8"))
    class_to_id = {name: int(idx) for idx, name in data["classes"].items()}
    alias_to_id: dict[str, int] = {k.lower(): v for k, v in class_to_id.items()}
    for src_name, canonical in data.get("source_mappings", {}).items():
        if canonical in class_to_id:
            alias_to_id[src_name.lower()] = class_to_id[canonical]
    return class_to_id, alias_to_id


def voc_box_to_yolo(
    xmin: float, ymin: float, xmax: float, ymax: float, width: float, height: float
) -> tuple[float, float, float, float] | None:
    if width <= 0 or height <= 0:
        return None
    x1 = max(0.0, min(width, xmin))
    y1 = max(0.0, min(height, ymin))
    x2 = max(0.0, min(width, xmax))
    y2 = max(0.0, min(height, ymax))
    bw = x2 - x1
    bh = y2 - y1
    if bw <= 0.5 or bh <= 0.5:
        return None
    cx = (x1 + x2) / 2.0 / width
    cy = (y1 + y2) / 2.0 / height
    return (cx, cy, bw / width, bh / height)


def convert_voc_file(
    xml_path: Path,
    alias_to_id: dict[str, int],
) -> tuple[str | None, list[str], int]:
    """Parse one Pascal VOC XML file and return (image_filename, yolo_lines, skipped_count)."""
    tree = ET.parse(xml_path)
    root = tree.getroot()
    filename = root.findtext("filename")
    size = root.find("size")
    if size is None:
        return filename, [], 0
    width = float(size.findtext("width") or 0)
    height = float(size.findtext("height") or 0)

    lines: list[str] = []
    skipped = 0
    for obj in root.findall("object"):
        raw_name = (obj.findtext("name") or "").strip().lower()
        class_id = alias_to_id.get(raw_name)
        if class_id is None:
            skipped += 1
            continue
        bnd = obj.find("bndbox")
        if bnd is None:
            skipped += 1
            continue
        box = voc_box_to_yolo(
            float(bnd.findtext("xmin") or 0),
            float(bnd.findtext("ymin") or 0),
            float(bnd.findtext("xmax") or 0),
            float(bnd.findtext("ymax") or 0),
            width,
            height,
        )
        if box is None:
            skipped += 1
            continue
        cx, cy, w, h = box
        lines.append(f"{class_id} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")

    return filename, lines, skipped


def convert_coco_json(
    coco_json: Path,
    images_dir: Path,
    out_dir: Path,
    alias_to_id: dict[str, int],
    camera_id: str,
    date_tag: str,
    lighting: str,
    weather: str,
) -> dict[str, int]:
    payload: dict[str, Any] = json.loads(coco_json.read_text(encoding="utf-8"))
    cat_to_canonical = {
        int(c["id"]): alias_to_id.get(str(c["name"]).strip().lower())
        for c in payload.get("categories", [])
    }
    imgs = {int(i["id"]): i for i in payload.get("images", [])}
    anns_by_img: dict[int, list[dict[str, Any]]] = {}
    for ann in payload.get("annotations", []):
        anns_by_img.setdefault(int(ann["image_id"]), []).append(ann)

    out_images = out_dir / "images"
    out_labels = out_dir / "labels"
    out_meta = out_dir / "meta"
    for d in (out_images, out_labels, out_meta):
        d.mkdir(parents=True, exist_ok=True)

    converted = 0
    labels_written = 0
    skipped = 0
    for img_id, img_info in imgs.items():
        fname = str(img_info["file_name"])
        src_img = images_dir / fname
        if not src_img.exists():
            skipped += 1
            continue
        w = float(img_info.get("width") or 0)
        h = float(img_info.get("height") or 0)
        lines: list[str] = []
        for ann in anns_by_img.get(img_id, []):
            cid = cat_to_canonical.get(int(ann["category_id"]))
            if cid is None:
                skipped += 1
                continue
            bx, by, bw, bh = ann.get("bbox", [0, 0, 0, 0])
            yolo = voc_box_to_yolo(bx, by, bx + bw, by + bh, w, h)
            if yolo is None:
                skipped += 1
                continue
            cx, cy, nw, nh = yolo
            lines.append(f"{cid} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")

        stem = Path(fname).stem
        shutil.copy2(src_img, out_images / Path(fname).name)
        (out_labels / f"{stem}.txt").write_text("\n".join(lines), encoding="utf-8")
        (out_meta / f"{stem}.meta.json").write_text(
            json.dumps(
                {
                    "camera_id": camera_id,
                    "date": date_tag,
                    "lighting": lighting,
                    "weather": weather,
                    "source": "coco",
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        converted += 1
        labels_written += len(lines)

    return {"images": converted, "boxes": labels_written, "skipped": skipped}


def convert_voc_dir(
    voc_dir: Path,
    images_dir: Path,
    out_dir: Path,
    alias_to_id: dict[str, int],
    camera_id: str,
    date_tag: str,
    lighting: str,
    weather: str,
) -> dict[str, int]:
    out_images = out_dir / "images"
    out_labels = out_dir / "labels"
    out_meta = out_dir / "meta"
    for d in (out_images, out_labels, out_meta):
        d.mkdir(parents=True, exist_ok=True)

    converted = 0
    boxes = 0
    skipped = 0
    for xml_path in sorted(voc_dir.glob("*.xml")):
        fname, lines, sk = convert_voc_file(xml_path, alias_to_id)
        skipped += sk
        if not fname:
            continue
        src_img = images_dir / Path(fname).name
        if not src_img.exists():
            # Try matching stem across common image extensions
            stem = xml_path.stem
            for ext in (".jpg", ".jpeg", ".png", ".JPG", ".PNG"):
                candidate = images_dir / f"{stem}{ext}"
                if candidate.exists():
                    src_img = candidate
                    break
        if not src_img.exists():
            skipped += 1
            continue

        stem = src_img.stem
        shutil.copy2(src_img, out_images / src_img.name)
        (out_labels / f"{stem}.txt").write_text("\n".join(lines), encoding="utf-8")
        (out_meta / f"{stem}.meta.json").write_text(
            json.dumps(
                {
                    "camera_id": camera_id,
                    "date": date_tag,
                    "lighting": lighting,
                    "weather": weather,
                    "source": "voc",
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        converted += 1
        boxes += len(lines)

    return {"images": converted, "boxes": boxes, "skipped": skipped}


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert VOC/COCO annotations to RunwayPulse YOLO format")
    parser.add_argument("--taxonomy", type=Path, default=Path("ml/data/classes.yaml"))
    parser.add_argument("--voc-dir", type=Path, default=None)
    parser.add_argument("--coco-json", type=Path, default=None)
    parser.add_argument("--images-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--camera-id", default="cam-unknown")
    parser.add_argument("--date", default="undated")
    parser.add_argument("--lighting", choices=["day", "dusk", "night"], default="day")
    parser.add_argument("--weather", choices=["clear", "rain", "fog", "glare"], default="clear")
    args = parser.parse_args()

    _, alias_to_id = load_taxonomy(args.taxonomy)
    if args.voc_dir:
        stats = convert_voc_dir(
            args.voc_dir, args.images_dir, args.out, alias_to_id,
            args.camera_id, args.date, args.lighting, args.weather,
        )
    elif args.coco_json:
        stats = convert_coco_json(
            args.coco_json, args.images_dir, args.out, alias_to_id,
            args.camera_id, args.date, args.lighting, args.weather,
        )
    else:
        parser.error("Provide either --voc-dir or --coco-json")
        return 2

    print(json.dumps(stats, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
