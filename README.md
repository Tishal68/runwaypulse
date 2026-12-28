# RunwayPulse

**Airside Computer Vision Console** for real-time runway occupancy monitoring, Runway Occupancy Time (ROT) tracking, incursion/separation risk evaluation, FOD & wildlife hazard triage, and turnaround TOBT milestones.

> **Safety Notice:** RunwayPulse is a situational-awareness and engineering prototype. It is **not** certified for primary air traffic control (ATC) separation or safety-critical operational decisions.

## Features

- **Live Monitor** — Video canvas with client-side TensorFlow.js COCO-SSD (`lite_mobilenet_v2` / `mobilenet_v2`) + motion-CV fallback, interactive ROI polygon & Dep/TDZ tripwire calibration, debounce tuning, risk matrix, event ticker, and local video upload (`.mp4`, `.webm`, `.mov`, etc.).
- **Analytics** — ROT distribution histogram, SLA compliance (`≤ 50.0s`), movement breakdown, confidence profile, and RFC-4180 / formula-safe CSV export.
- **Flight Archive** — Searchable and filterable movement log with inspection drawer, timeline, and snapshot view.
- **FOD & Wildlife** — Hazard queue with severity badges, inspection photography, coordinates, and `Open → Dispatched → Cleared` workflow.
- **Turnaround & TOBT** — Stand cards with live countdowns and 6-step milestone progression.
- **Settings** — Dual-mode switcher (`Local Video CV` vs `FastAPI + YOLO11m` backend), URL validation, connection test, CV defaults, and demo reset.

## Repository Structure

```text
runwaypulse/
├── .github/
│   ├── ISSUE_TEMPLATE/        # Bug report & feature request templates
│   ├── workflows/ci.yml       # CI pipeline (typecheck, tests, build, audit)
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   └── ARCHITECTURE.md        # Architecture, state flow & backend API contract
├── public/
│   └── favicon.ico            # App icon
├── scripts/
│   └── benchmark.ts           # CV tracker & feature-scaling stress benchmarks
├── src/
│   ├── app/
│   │   └── App.tsx            # App shell & orchestration
│   ├── assets/images/         # Bundled static imagery (ES-imported)
│   ├── components/
│   │   ├── layout/            # Sidebar & TopBar chrome
│   │   └── ErrorBoundary.tsx  # React error boundary
│   ├── data/
│   │   └── seedData.ts        # Runway geometries & seeded demo records
│   ├── features/              # Feature-grouped views
│   │   ├── analytics/
│   │   ├── archive/
│   │   ├── hazards/
│   │   ├── live-monitor/
│   │   ├── settings/
│   │   └── turnaround/
│   ├── services/              # Backend REST/WS client & TF.js detector
│   ├── types/                 # Shared TypeScript domain models
│   ├── utils/                 # CV tracking, NMS, ROT & simulation helpers
│   ├── index.css              # Tailwind v4 styles
│   └── main.tsx               # React entrypoint
├── tests/                     # Unit, regression & security tests (node:test)
├── .editorconfig
├── .env.example
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── SECURITY.md
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Getting Started

### Prerequisites

- **Node.js** `>= 20`
- **npm** `>= 10`

### Install & Run

```bash
git clone https://github.com/Tishal68/runwaypulse.git
cd runwaypulse
npm install
npm run dev
```

Open `http://localhost:3000`.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on port `3000` |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run typecheck` | Run TypeScript check (`tsc --noEmit`) |
| `npm test` | Run unit, regression, and security test suite |
| `npm run bench` | Run CV performance & feature-scaling benchmarks |
| `npm run audit` | Check npm dependencies for vulnerabilities |
| `npm run clean` | Remove `dist/` build artifacts |

## Optional FastAPI + ByteTrack + TimescaleDB + MinIO + ADS-B Stack

Run the full production backend stack with Docker Compose:

```bash
cp .env.example .env
docker compose up --build
```

Services started:
- **PostgreSQL + TimescaleDB** (`:5432`) — flights, alerts, immutable audit log, runway calibration, telemetry hypertable
- **MinIO / S3** (`:9000` API, `:9001` console) — evidence snapshots & validated video uploads
- **FastAPI Backend** (`:8000`) — REST, WebSocket telemetry, 4-point DLT homography calibration, ByteTrack, SAHI tiling, camera health, optional ADS-B (`dump1090` / `opensky`), Prometheus `/metrics`
- **Nginx Frontend** (`:8080`) — built console proxying `/api/`, `/ws/`, `/health`, and `/metrics`

### Local Backend Dev (No Docker)

```bash
py -3 -m venv backend/.venv
backend/.venv/Scripts/pip install -r backend/requirements.txt pillow
backend/.venv/Scripts/pytest -v backend/tests ml/tests
backend/.venv/Scripts/uvicorn app.main:app --app-dir backend --reload
```

### ML Training & Export Pipeline (`ml/`)

Includes a verified 6-class taxonomy (`aircraft_surface`, `aircraft_airborne`, `ground_vehicle`, `person`, `wildlife_bird`, `fod_debris`), **FOD-A** dataset downloader, VOC/COCO → YOLO converter, dataset validator with leakage detection, leak-free `camera_id:date` group splitter, **YOLO11m** & **RT-DETR-l** training scripts, **ONNX/TensorRT** exporter, and **SAHI** evaluation gate runner. See [`ml/README.md`](ml/README.md).

> **Hardware Note:** Custom GPU training and TensorRT `.engine` compilation require an NVIDIA CUDA GPU; no fake weights or fabricated accuracy metrics are shipped.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for payload schemas and security notes.

## Contributing & Security

- Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md)
- Vulnerability reporting: see [SECURITY.md](SECURITY.md)
- License: [MIT](LICENSE)
