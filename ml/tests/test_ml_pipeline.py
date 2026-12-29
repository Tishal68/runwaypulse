"""Unit tests for the RunwayPulse ML dataset ingestion, validation, leak-free split, and gate evaluation."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from evaluate_sahi import compute_latency_percentiles, evaluate_gates, extract_class_recall
from ingest_and_convert import convert_voc_dir, load_taxonomy
from split_dataset import split_dataset
from validate_dataset import validate_staging_dir

TAXONOMY = Path(__file__).resolve().parents[1] / "data" / "classes.yaml"


def _write_sample(voc_dir: Path, img_dir: Path, stem: str, obj_name: str) -> None:
    img = Image.new("RGB", (640, 480), color=(100, 110, 120))
    img.save(img_dir / f"{stem}.jpg")
    xml = f"""
    <annotation>
      <filename>{stem}.jpg</filename>
      <size><width>640</width><height>480</height><depth>3</depth></size>
      <object>
        <name>{obj_name}</name>
        <bndbox><xmin>100</xmin><ymin>120</ymin><xmax>220</xmax><ymax>200</ymax></bndbox>
      </object>
    </annotation>
    """
    (voc_dir / f"{stem}.xml").write_text(xml, encoding="utf-8")


def test_voc_convert_validate_and_leak_free_group_split(tmp_path: Path):
    raw_voc = tmp_path / "raw_voc"
    raw_img = tmp_path / "raw_img"
    staging = tmp_path / "staging"
    out_split = tmp_path / "split"
    raw_voc.mkdir()
    raw_img.mkdir()

    _, alias_to_id = load_taxonomy(TAXONOMY)
    assert alias_to_id["bolt"] == 5  # fod_debris
    assert alias_to_id["airplane"] == 0  # aircraft_surface
    assert alias_to_id["bird"] == 4  # wildlife_bird

    # Two distinct camera/day sessions
    _write_sample(raw_voc, raw_img, "s1_a", "bolt")
    _write_sample(raw_voc, raw_img, "s1_b", "airplane")
    stats1 = convert_voc_dir(raw_voc, raw_img, staging, alias_to_id, "cam1", "2026-12-01", "day", "clear")
    assert stats1["images"] == 2 and stats1["boxes"] == 2

    val_report = validate_staging_dir(staging, TAXONOMY)
    assert val_report["ok"] is True
    assert val_report["class_counts"]["fod_debris"] == 1
    assert val_report["class_counts"]["aircraft_surface"] == 1

    # Add a second camera session directly into staging
    meta2 = staging / "meta" / "s1_b.meta.json"
    meta2.write_text(
        json.dumps({"camera_id": "cam2", "date": "2026-12-02", "lighting": "night", "weather": "rain"}),
        encoding="utf-8",
    )

    counts = split_dataset(staging, out_split, train_ratio=0.5, val_ratio=0.25, seed=1)
    assert sum(counts.values()) == 2
    split_report = validate_staging_dir(out_split, TAXONOMY)
    assert split_report["ok"] is True
    assert split_report["leakage"] == []


def test_validator_catches_cross_split_leakage_and_bad_boxes(tmp_path: Path):
    for split in ("train", "val"):
        (tmp_path / "images" / split).mkdir(parents=True)
        (tmp_path / "labels" / split).mkdir(parents=True)
        (tmp_path / "meta" / split).mkdir(parents=True)
        Image.new("RGB", (64, 64)).save(tmp_path / "images" / split / "f1.jpg")
        (tmp_path / "meta" / split / "f1.meta.json").write_text(
            json.dumps({"camera_id": "cam1", "date": "2026-12-01", "lighting": "day", "weather": "clear"}),
            encoding="utf-8",
        )
    # Invalid normalized box width > 1.0 in train
    (tmp_path / "labels" / "train" / "f1.txt").write_text("0 0.5 0.5 1.4 0.3", encoding="utf-8")
    (tmp_path / "labels" / "val" / "f1.txt").write_text("0 0.5 0.5 0.2 0.2", encoding="utf-8")

    rep = validate_staging_dir(tmp_path, TAXONOMY)
    assert rep["ok"] is False
    assert len(rep["leakage"]) == 1
    assert any("invalid normalized bbox" in e for e in rep["errors"])


def test_eval_gates_and_latency_percentiles():
    lat = compute_latency_percentiles([10.0, 20.0, 30.0, 40.0, 50.0])
    assert lat["p50_ms"] == 30.0
    assert lat["p95_ms"] == 48.0
    assert evaluate_gates(0.93, 0.92, 48.0)["all_passed"] is True
    assert evaluate_gates(0.85, 0.92, 48.0)["all_passed"] is False
    assert evaluate_gates(0.93, 0.70, 48.0)["all_passed"] is False
    assert evaluate_gates(0.93, 0.92, 120.0)["all_passed"] is False


def test_extract_class_recall_single_active_class():
    class _FakeBox:
        r = [0.9904]
        ap_class_index = [5]

    class _FakeMetrics:
        names = {
            0: "aircraft_surface",
            1: "aircraft_airborne",
            2: "ground_vehicle",
            3: "person",
            4: "wildlife_bird",
            5: "fod_debris",
        }
        box = _FakeBox()

    assert extract_class_recall(_FakeMetrics(), "fod_debris") == 0.9904
    assert extract_class_recall(_FakeMetrics(), "aircraft_surface") is None
