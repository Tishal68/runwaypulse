# RunwayPulse Architecture

## Overview

RunwayPulse is a React 19 + TypeScript + Vite 8 + Tailwind v4 airside computer vision console designed to operate in two modes:

1. **Local Video CV (Browser)** — Runs TensorFlow.js COCO-SSD (`lite_mobilenet_v2` or `mobilenet_v2`) directly in the browser on user-supplied or bundled runway video, with pixel-differencing motion fallback if WebGL/model initialization fails.
2. **Live FastAPI Backend** — Connects over HTTP/MJPEG and WebSocket to an external Python FastAPI + YOLO11m inference service.

## Layering

- `src/app/` — Root state coordination, theme persistence, clock/TOBT ticks, WebSocket wiring, and runway selection.
- `src/components/` — Reusable shell UI (`Sidebar`, `TopBar`, `ErrorBoundary`).
- `src/features/` — Self-contained operational views (`live-monitor`, `analytics`, `archive`, `hazards`, `turnaround`, `settings`).
- `src/services/` — External boundaries (`videoDetector.ts` for TF.js, `backendClient.ts` for REST/WS URL validation & fetching).
- `src/utils/` — Pure deterministic domain logic (`cvTracker.ts` for NMS/tracking/motion/CSV, `simulation.ts` for filtering/formatting/URL validation).
- `src/types/` — Shared TypeScript domain contracts (`aviation.ts`).

## Optional FastAPI Backend Contract

| Endpoint | Protocol | Purpose |
| :--- | :--- | :--- |
| `/health` | HTTP `GET` | Liveness & latency probe |
| `/api/stream` | HTTP `GET` | MJPEG runway video feed |
| `/ws/telemetry` | WebSocket | Live tracks, latency, FPS, ROT & event push |
| `/api/flights` | HTTP `GET` | Flight archive movement history |
| `/api/alerts` | HTTP `GET` | FOD, wildlife, and incursion alert queue |

All URLs constructed from user settings pass through `validateBackendUrl()`, rejecting non-HTTP(S) schemes, embedded credentials, and invalid inputs.

## Key Improvement Opportunities (Roadmap)

- Full WebSocket exponential backoff reconnect & runtime schema validation (e.g., Zod).
- True per-runway video/object-URL map so uploaded clips stay attached per runway across switches.
- Homography camera calibration for real-world meters/knots instead of screen-space heuristics.
- Persistent database backend (PostgreSQL + Alembic) and decoupled YOLO11m + ByteTrack worker.
