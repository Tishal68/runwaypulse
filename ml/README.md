# RunwayPulse ML Training & Evaluation Pipeline

> **Hardware Reality Note:** Training YOLO11m / RT-DETR-l and compiling TensorRT `.engine` FP16 binaries requires an **NVIDIA CUDA GPU** (e.g., L4 / A10G / RTX 4090 / Google Colab GPU). No custom weights are fabricated or committed in this repo.

## 1. Taxonomy (6 Classes)

Defined in [`data/classes.yaml`](data/classes.yaml):

| ID | Class | Purpose |
| -: | :--- | :--- |
| 0 | `aircraft_surface` | Taxiing, lining up, rolling out aircraft inside active ROI |
| 1 | `aircraft_airborne` | Final approach / climbing departures above runway plane |
| 2 | `ground_vehicle` | Tugs, fuel trucks, follow-me, ARFF, maintenance vans |
| 3 | `person` | Unauthorized personnel on runway/apron safety zone |
| 4 | `wildlife_bird` | Single birds & flocks near approach/runway |
| 5 | `fod_debris` | Bolts, nuts, washers, tire rubber, metal/plastic fragments |

## 2. Build the Labeled Dataset (Day / Night / Rain / FOD)

1. Download the verified public **FOD-A** dataset ([FOD-UNOmaha/FOD-data](https://github.com/FOD-UNOmaha/FOD-data)):
   ```bash
   python ml/scripts/download_sources.py --source fod-a
   ```
2. Add your own recorded airside footage covering **day, dusk, night, rain, fog, and glare** with camera/date tags.
3. Convert Pascal VOC XML or COCO JSON to normalized YOLO format with sidecar metadata:
   ```bash
   python ml/scripts/ingest_and_convert.py \
     --voc-dir ml/datasets/raw/fod-a-raw/Annotations \
     --images-dir ml/datasets/raw/fod-a-raw/JPEGImages \
     --out ml/datasets/staging \
     --camera-id rwy27l-cam1 --date 2026-12-28 --lighting day --weather clear
   ```
4. Validate integrity & check domain coverage (fails on invalid boxes, missing labels, or leakage):
   ```bash
   python ml/scripts/validate_dataset.py --data ml/datasets/staging
   ```
5. Create a **leak-free group split** (`train` / `val` / `test` grouped strictly by `camera_id:date`):
   ```bash
   python ml/scripts/split_dataset.py --src ml/datasets/staging --out ml/datasets/runwaypulse_v1
   ```
6. Re-run `validate_dataset.py --data ml/datasets/runwaypulse_v1` to confirm **0** cross-split leakage.

## 3. Train YOLO11m & RT-DETR-l

```bash
pip install -r ml/requirements.txt

# Primary detector (YOLO11m @ 1280px)
python ml/scripts/train_yolo11.py --data ml/dataset.yaml --epochs 100 --imgsz 1280 --batch 8 --device 0

# Architecture comparison (RT-DETR-l @ 960px)
python ml/scripts/train_rtdetr.py --data ml/dataset.yaml --epochs 80 --imgsz 960 --batch 4 --device 0
```

## 4. Export to ONNX & TensorRT

```bash
python ml/scripts/export_model.py \
  --weights ml/runs/yolo11m_airside/weights/best.pt \
  --imgsz 1280 --formats onnx engine --half
```

## 5. Evaluate with SAHI Tiling Against Engineering Gates

```bash
python ml/scripts/evaluate_sahi.py \
  --weights ml/runs/yolo11m_airside/weights/best.pt \
  --data ml/dataset.yaml \
  --split test \
  --sahi-sample-dir ml/datasets/runwaypulse_v1/images/test \
  --out ml/runs/eval_report.json
```

Acceptance gates enforced by `evaluate_sahi.py`:
- `mAP@50 >= 0.90`
- `fod_debris` recall `>= 0.90`
- Latency `p95 <= 80 ms`

Plug the exported ONNX/PT path into the backend via `MODEL_PATH` and `ENABLE_SAHI=true`.
