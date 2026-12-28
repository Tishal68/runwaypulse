"""SAHI-style overlapping tiled inference helper + pluggable ONNX/Ultralytics detector wrapper.

Slices high-resolution runway frames into overlapping tiles so tiny FOD bolts/fragments
and distant final-approach aircraft remain detectable, then remaps coordinates and merges with NMS.
"""

from __future__ import annotations

from typing import Callable

from .bytetrack import Detection, box_iou


def generate_slices(
    width: int,
    height: int,
    slice_size: int = 640,
    overlap_ratio: float = 0.2,
) -> list[tuple[int, int, int, int]]:
    """Return list of (x1, y1, x2, y2) pixel slices covering the full frame."""
    if width <= 0 or height <= 0:
        return []
    step = max(1, int(slice_size * (1.0 - max(0.0, min(0.6, overlap_ratio)))))

    def axis_starts(total: int) -> list[int]:
        if total <= slice_size:
            return [0]
        starts = list(range(0, total - slice_size, step))
        last = total - slice_size
        if not starts or starts[-1] != last:
            starts.append(last)
        return starts

    xs = axis_starts(width)
    ys = axis_starts(height)
    return [
        (x, y, min(width, x + slice_size), min(height, y + slice_size))
        for y in ys
        for x in xs
    ]


def remap_slice_detection(
    det_xyxy_conf_cls: tuple[float, float, float, float, float, str],
    slice_box: tuple[int, int, int, int],
    full_w: int,
    full_h: int,
) -> Detection:
    x1, y1, x2, y2, conf, cls_name = det_xyxy_conf_cls
    sx1, sy1, _, _ = slice_box
    gx1 = max(0.0, min(float(full_w), x1 + sx1))
    gy1 = max(0.0, min(float(full_h), y1 + sy1))
    gx2 = max(0.0, min(float(full_w), x2 + sx1))
    gy2 = max(0.0, min(float(full_h), y2 + sy1))
    return Detection(
        class_name=cls_name,
        confidence=conf,
        x=(gx1 / full_w) * 100.0,
        y=(gy1 / full_h) * 100.0,
        w=((gx2 - gx1) / full_w) * 100.0,
        h=((gy2 - gy1) / full_h) * 100.0,
    )


def class_aware_nms(detections: list[Detection], iou_threshold: float = 0.45) -> list[Detection]:
    ordered = sorted(detections, key=lambda d: d.confidence, reverse=True)
    kept: list[Detection] = []
    for cand in ordered:
        cb = (cand.x, cand.y, cand.w, cand.h)
        if any(
            ex.class_name == cand.class_name and box_iou((ex.x, ex.y, ex.w, ex.h), cb) >= iou_threshold
            for ex in kept
        ):
            continue
        kept.append(cand)
    return kept


def run_sliced_inference(
    full_w: int,
    full_h: int,
    tile_infer_fn: Callable[[tuple[int, int, int, int]], list[tuple[float, float, float, float, float, str]]],
    slice_size: int = 640,
    overlap_ratio: float = 0.2,
    nms_iou: float = 0.45,
) -> list[Detection]:
    """Run arbitrary tile detector callable over SAHI slices + global remapping + NMS."""
    merged: list[Detection] = []
    for sl in generate_slices(full_w, full_h, slice_size=slice_size, overlap_ratio=overlap_ratio):
        for raw_det in tile_infer_fn(sl):
            merged.append(remap_slice_detection(raw_det, sl, full_w, full_h))
    return class_aware_nms(merged, iou_threshold=nms_iou)
