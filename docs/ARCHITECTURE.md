# RunwayPulse Architecture

## Overview

RunwayPulse supports two operating modes:

1. **Local Video CV (Browser)** — Lazy-loads TensorFlow.js COCO-SSD (`lite_mobilenet_v2` or `mobilenet_v2`) directly in the browser on per-runway uploaded videos, with motion-masked selective background fallback and honest `UNCALIBRATED` markings.
2. **Full FastAPI Engineering Backend (`backend/`)** — Connects over HTTP/MJPEG and WebSocket to a FastAPI service backed by **PostgreSQL + TimescaleDB** (SQLite for local zero-Docker dev), **MinIO/S3** (local disk fallback), **4-point DLT homography calibration**, **ByteTrack** Kalman tracking, **SAHI** tiled inference support, **camera health diagnostics**, optional **ADS-B** enrichment (`dump1090` / `opensky`), and **Prometheus `/metrics`**.

## Monorepo Layout

- `src/` — React 19 + TypeScript (strict) + Vite 8 + Tailwind v4 frontend console.
- `tests/` — Frontend unit, monitoring, CV regression, and security test suites (`node:test`).
- `scripts/benchmark.ts` — Scaling & performance benchmark harness.
- `backend/` — FastAPI app, SQLAlchemy 2.0 ORM, Alembic migrations, CV modules (`homography.py`, `bytetrack.py`, `sahi_detector.py`, `camera_health.py`), ADS-B adapter, object storage, and pytest suites.
- `ml/` — 6-class airside taxonomy, FOD-A downloader, VOC/COCO converter, validator, leak-free group splitter, YOLO11m & RT-DETR-l training scripts, ONNX/TensorRT exporter, and SAHI evaluation gates.
- `docker-compose.yml` — TimescaleDB + MinIO + FastAPI backend + Nginx frontend.

## Backend API Contract

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/health` | `GET` | Liveness, storage/DB backend, ADS-B mode, WS client count |
| `/api/ready` | `GET` | Database connectivity & SAHI readiness |
| `/metrics` | `GET` | Prometheus text exposition metrics |
| `/api/runways` | `GET` | List persisted runway configurations & homography calibration |
| `/api/runways/{id}/config` | `PUT` | Update ROI polygon, TDZ line, thresholds, RTSP source |
| `/api/runways/{id}/calibrate` | `POST` | Solve 4-point DLT homography (pixel → meters) + reprojection RMSE |
| `/api/flights` | `GET` / `POST` | Paginated flight records / ingest new movement |
| `/api/flights/export.csv` | `GET` | RFC-4180 + CWE-1236 formula-safe CSV export |
| `/api/alerts` | `GET` / `POST` | Hazard queue with 30s deduplication cooldown |
| `/api/alerts/{id}/status` | `PATCH` | Audited state machine (`Open → Acknowledged → Dispatched → Resolved`) |
| `/api/turnarounds` | `GET` | Stand turnaround list |
| `/api/turnarounds/{id}/advance` | `PATCH` | Advance turnaround milestone |
| `/api/analytics/summary` | `GET` | Server-computed avg ROT, linear-interpolated P90, SLA %, breakdowns |
| `/api/adsb/nearby` | `GET` | Nearby aircraft from configured `dump1090` or `OpenSky` feed |
| `/api/uploads/video` | `POST` | Magic-byte validated MP4/MOV/M4V/WebM upload to MinIO/S3 |
| `/api/media/{key}` | `GET` | Path-traversal-safe evidence snapshot/video retrieval |
| `/api/telemetry/ingest` | `POST` | Worker telemetry ingest → TimescaleDB + WebSocket fan-out |
| `/api/stream/{id}` | `GET` | Returns honest `503` until a live RTSP CV worker is connected |
| `/ws/telemetry` & `/ws/telemetry/{id}` | `WS` | Real-time telemetry stream with `ping`/`pong` and sequence numbers |

## Security Boundaries

- **Optional Auth**: Set `API_KEY` to require `X-API-Key` (constant-time `compare_digest`) on all mutating routes.
- **CSV Export (CWE-1236)**: Formula neutralization on both frontend and backend exports.
- **Uploads & Media**: Magic-byte validation (`ftyp` / EBML), max-size cap, UUID keys, strict path-traversal rejection.
- **URL Validation**: `validateBackendUrl()` blocks non-HTTP(S) schemes, embedded credentials, and oversized URLs; Settings warns on plaintext remote `http://`.
- **Operational Scope**: Decision-support / situational-awareness prototype — not certified for primary ATC separation control.
