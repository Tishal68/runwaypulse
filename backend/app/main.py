"""RunwayPulse FastAPI Backend — REST, WebSocket Telemetry, Homography Calibration, S3/MinIO, ADS-B, Prometheus Metrics."""

from __future__ import annotations

import inspect
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import desc, text
from sqlalchemy.orm import Session

from .adsb import fetch_nearby_adsb
from .config import settings
from .cv.homography import solve_homography
from .cv.onnx_detector import OnnxYoloDetector, ensure_model_downloaded, resolve_model_path
from .database import SessionLocal, engine, get_db, init_db
from .metrics import metrics
from .models import (
    AlertAuditEventModel,
    FlightRecordModel,
    HazardAlertModel,
    RunwayConfig,
    TelemetrySampleModel,
    TurnaroundModel,
)
from .schemas import (
    AlertCreate,
    AlertStatusTransitionRequest,
    FlightCreate,
    HomographyCalibrationRequest,
    RunwayConfigUpdate,
    TelemetryIngestRequest,
)
from .security import csv_safe_cell, is_valid_video_upload, require_operator_auth
from .seed import ensure_default_runways, seed_demo_records_if_empty
from .storage import storage
from .ws_hub import hub

detector = OnnxYoloDetector(settings.model_path, settings.general_model_path)

ALLOWED_ALERT_TRANSITIONS: dict[str, set[str]] = {
    "Open": {"Acknowledged", "Dispatched"},
    "Acknowledged": {"Dispatched", "Resolved"},
    "Dispatched": {"Resolved"},
    "Resolved": {"Open"},
}


def utc_hhmmss() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M:%S")


def serialize_runway(cfg: RunwayConfig) -> dict[str, Any]:
    return {
        "runwayId": cfg.runway_id,
        "headingDeg": cfg.heading_deg,
        "roiPolygon": cfg.roi_polygon,
        "tdzLine": cfg.tdz_line,
        "confidenceThreshold": cfg.confidence_threshold,
        "nmsIouThreshold": cfg.nms_iou_threshold,
        "incursionConfirmFrames": cfg.incursion_confirm_frames,
        "streamSource": cfg.stream_source,
        "controlPoints": cfg.control_points,
        "homographyMatrix": cfg.homography_matrix,
        "reprojectionRmseM": cfg.reprojection_rmse_m,
        "isCalibrated": cfg.is_calibrated,
        "refLat": cfg.ref_lat,
        "refLon": cfg.ref_lon,
    }


def serialize_flight(row: FlightRecordModel) -> dict[str, Any]:
    return {
        "id": row.id,
        "timestampUtc": row.timestamp_utc,
        "trackId": row.track_id,
        "callsign": row.callsign,
        "icaoHex": row.icao_hex,
        "aircraftType": row.aircraft_type,
        "runway": row.runway,
        "operation": row.operation,
        "touchdownQuality": row.touchdown_quality,
        "rotSec": row.rot_sec,
        "status": row.status,
        "maxSpeedKt": row.max_speed_kt,
        "tdzOffsetM": row.tdz_offset_m,
        "exitTaxiway": row.exit_taxiway,
        "confidence": row.confidence,
        "source": row.source,
        "calibrated": row.calibrated,
        "snapshotVariant": "day",
        "snapshotDataUrl": f"/api/media/{row.snapshot_key}" if row.snapshot_key else None,
        "bboxSnapshot": row.bbox_snapshot or {"x": 40, "y": 40, "w": 12, "h": 8},
        "timeline": row.timeline or [],
    }


def serialize_alert(row: HazardAlertModel) -> dict[str, Any]:
    return {
        "id": row.id,
        "timestampUtc": row.timestamp_utc,
        "category": row.category,
        "title": row.title,
        "description": row.description,
        "severity": row.severity,
        "status": row.status,
        "sector": row.sector,
        "coordinates": row.coordinates,
        "sizeCm": row.size_cm,
        "countLabel": row.count_label,
        "confidence": row.confidence,
        "imageUrl": f"/api/media/{row.image_key}" if row.image_key else None,
        "dispatchedUnit": row.dispatched_unit,
        "source": row.source,
        "dedupeKey": row.dedupe_key,
        "lastTriggeredMs": int(row.last_triggered_at.timestamp() * 1000),
        "updatedAtUtc": row.updated_at_utc,
        "auditTrail": [
            {
                "timestampUtc": e.timestamp_utc,
                "action": e.action,
                "note": e.note,
            }
            for e in row.audit_events
        ],
    }


def serialize_turnaround(row: TurnaroundModel) -> dict[str, Any]:
    return {
        "id": row.id,
        "flightNumber": row.flight_number,
        "aircraftType": row.aircraft_type,
        "gate": row.gate,
        "origin": row.origin,
        "destination": row.destination,
        "arrivedUtc": row.arrived_utc,
        "tobtRemainingSec": row.tobt_remaining_sec,
        "currentStepIndex": row.current_step_index,
        "milestones": row.milestones,
        "groundHandler": row.ground_handler,
        "source": row.source,
    }


def linear_percentile(values: list[float], p: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    if len(s) == 1:
        return round(s[0], 2)
    pos = max(0.0, min(1.0, p)) * (len(s) - 1)
    lo = int(pos)
    hi = min(len(s) - 1, lo + 1)
    return round(s[lo] + (s[hi] - s[lo]) * (pos - lo), 2)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    storage.ensure_bucket()
    if settings.model_url:
        try:
            ensure_model_downloaded(settings.model_url, settings.model_path)
        except Exception as exc:  # pragma: no cover - non-fatal startup log
            print(f"[RunwayPulse] Warning: MODEL_URL download skipped ({exc})")
    with SessionLocal() as db:
        ensure_default_runways(db)
        if settings.seed_demo_data:
            seed_demo_records_if_empty(db)
    yield


app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)

cors_kwargs: dict[str, Any] = {
    "allow_origins": settings.cors_origin_list,
    "allow_origin_regex": settings.cors_origin_regex or None,
    "allow_credentials": True,
    "allow_methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    "allow_headers": ["*"],
}
if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
    cors_kwargs["allow_private_network"] = True

app.add_middleware(CORSMiddleware, **cors_kwargs)


@app.middleware("http")
async def count_requests(request: Request, call_next):
    metrics.inc_requests()
    response = await call_next(request)
    if request.headers.get("access-control-request-private-network") == "true":
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


# --- Health, Readiness & Prometheus Metrics ---


@app.get("/health")
def health() -> dict[str, Any]:
    resolved_model = resolve_model_path(settings.model_path)
    return {
        "status": "ok",
        "version": settings.app_version,
        "storage": storage.backend_name,
        "database": engine.dialect.name,
        "modelConfigured": resolved_model is not None,
        "modelLoaded": detector._session is not None,
        "modelPath": str(resolved_model) if resolved_model else None,
        "adsbMode": settings.adsb_mode,
        "wsClients": hub.client_count,
    }


@app.get("/api/ready")
def ready(db: Session = Depends(get_db)) -> dict[str, Any]:
    db.execute(text("SELECT 1"))
    resolved_model = resolve_model_path(settings.model_path)
    return {
        "ready": True,
        "database": engine.dialect.name,
        "storage": storage.backend_name,
        "sahiEnabled": settings.enable_sahi,
        "modelAvailable": resolved_model is not None,
        "streamAttached": False,
    }


@app.get("/api/model/status")
def model_status() -> dict[str, Any]:
    return detector.get_status()


def _is_valid_image_upload(filename: str, header: bytes) -> bool:
    ext = Path(filename).suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp"}:
        return False
    if header.startswith(b"\xff\xd8\xff"):  # JPEG
        return True
    if header.startswith(b"\x89PNG\r\n\x1a\n"):  # PNG
        return True
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":  # WebP
        return True
    return False


@app.post("/api/detect/image")
async def detect_image(
    file: UploadFile = File(...),
    conf: float = Query(default=0.25, ge=0.01, le=0.99),
    iou: float = Query(default=0.45, ge=0.05, le=0.95),
    sahi: bool = Query(default=True),
    max_fod_area_pct: float = Query(default=25.0, ge=0.0, le=100.0),
) -> dict[str, Any]:
    filename = file.filename or "frame.jpg"
    header = await file.read(32)
    if not _is_valid_image_upload(filename, header):
        raise HTTPException(
            status_code=400,
            detail="Invalid image file. Allowed formats: JPEG, PNG, WebP with valid magic bytes.",
        )

    max_bytes = 20 * 1024 * 1024
    rest = await file.read(max_bytes + 1)
    data = header + rest
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds max size (20 MB).")

    try:
        result = detector.detect_image_bytes(
            data,
            conf_threshold=conf,
            nms_iou=iou,
            enable_sahi=sahi and settings.enable_sahi,
            slice_size=settings.sahi_slice_size,
            overlap_ratio=settings.sahi_overlap,
            max_fod_area_pct=max_fod_area_pct,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to decode or run inference on image: {exc}") from exc

    return {
        "detections": result.detections,
        "count": len(result.detections),
        "filteredLargeFodCount": result.filtered_large_fod_count,
        "latencyMs": result.latency_ms,
        "imageWidth": result.image_width,
        "imageHeight": result.image_height,
        "slicesRun": result.slices_run,
        "sahiUsed": result.sahi_used,
        "provider": result.provider,
        "modelPath": result.model_path,
        "source": "BACKEND_ONNX",
    }


@app.get("/metrics", response_class=PlainTextResponse)
def prometheus_metrics(db: Session = Depends(get_db)) -> str:
    flights_count = db.query(FlightRecordModel).count()
    unresolved_alerts = (
        db.query(HazardAlertModel).filter(HazardAlertModel.status != "Resolved").count()
    )
    return metrics.render_prometheus(hub.client_count, flights_count, unresolved_alerts)


# --- Runways & 4-Point Homography Calibration ---


@app.get("/api/runways")
def list_runways(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return [serialize_runway(r) for r in db.query(RunwayConfig).order_by(RunwayConfig.runway_id).all()]


@app.put("/api/runways/{runway_id}/config")
def update_runway_config(
    runway_id: str,
    body: RunwayConfigUpdate,
    db: Session = Depends(get_db),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    cfg = db.get(RunwayConfig, runway_id)
    if cfg is None:
        raise HTTPException(status_code=404, detail=f"Runway '{runway_id}' not found.")
    for field_name, val in body.model_dump(exclude_unset=True).items():
        setattr(cfg, field_name, val)
    db.commit()
    db.refresh(cfg)
    return serialize_runway(cfg)


@app.post("/api/runways/{runway_id}/calibrate")
def calibrate_runway(
    runway_id: str,
    body: HomographyCalibrationRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    cfg = db.get(RunwayConfig, runway_id)
    if cfg is None:
        raise HTTPException(status_code=404, detail=f"Runway '{runway_id}' not found.")
    try:
        matrix, rmse_m = solve_homography(
            [p.image_xy for p in body.points],
            [p.world_xy_m for p in body.points],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cfg.control_points = [p.model_dump() for p in body.points]
    cfg.homography_matrix = matrix
    cfg.reprojection_rmse_m = rmse_m
    cfg.is_calibrated = True
    cfg.ref_lat = body.ref_lat
    cfg.ref_lon = body.ref_lon
    db.commit()
    db.refresh(cfg)
    return serialize_runway(cfg)


# --- Flights & Safe CSV Export ---


@app.get("/api/flights")
def list_flights(
    runway: str | None = Query(default=None),
    source: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=2000),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    q = db.query(FlightRecordModel)
    if runway:
        q = q.filter(FlightRecordModel.runway == runway)
    if source:
        q = q.filter(FlightRecordModel.source == source)
    rows = q.order_by(desc(FlightRecordModel.recorded_at)).offset(offset).limit(limit).all()
    return [serialize_flight(r) for r in rows]


@app.get("/api/flights/export.csv")
def export_flights_csv(
    runway: str | None = Query(default=None),
    source: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> Response:
    q = db.query(FlightRecordModel)
    if runway:
        q = q.filter(FlightRecordModel.runway == runway)
    if source:
        q = q.filter(FlightRecordModel.source == source)
    rows = q.order_by(desc(FlightRecordModel.recorded_at)).all()
    headers = [
        "UTC Timestamp", "Track ID", "Callsign", "ICAO Hex", "Aircraft Type",
        "Runway", "Operation", "Touchdown Quality", "ROT (sec)", "Max Speed (kt)",
        "Exit Taxiway", "Confidence", "Status", "Source", "Calibrated",
    ]
    lines = [",".join(headers)]
    for r in rows:
        lines.append(
            ",".join(
                csv_safe_cell(v)
                for v in [
                    r.timestamp_utc, r.track_id, r.callsign, r.icao_hex or "",
                    r.aircraft_type, r.runway, r.operation, r.touchdown_quality,
                    f"{r.rot_sec:.1f}", r.max_speed_kt, r.exit_taxiway,
                    f"{round(r.confidence * 100)}%", r.status, r.source,
                    "YES" if r.calibrated else "NO (EST.)",
                ]
            )
        )
    return Response(
        content="\n".join(lines),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="runwaypulse-flights.csv"'},
    )


@app.get("/api/flights/{flight_id}")
def get_flight(flight_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    row = db.get(FlightRecordModel, flight_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Flight record not found.")
    return serialize_flight(row)


@app.post("/api/flights", status_code=status.HTTP_201_CREATED)
def create_flight(
    body: FlightCreate,
    db: Session = Depends(get_db),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    fid = body.id or f"flt-{uuid.uuid4().hex[:10]}"
    row = FlightRecordModel(
        id=fid,
        timestamp_utc=body.timestampUtc,
        track_id=body.trackId,
        callsign=body.callsign,
        icao_hex=body.icaoHex,
        aircraft_type=body.aircraftType,
        runway=body.runway,
        operation=body.operation,
        touchdown_quality=body.touchdownQuality,
        rot_sec=body.rotSec,
        status=body.status,
        max_speed_kt=body.maxSpeedKt,
        tdz_offset_m=body.tdzOffsetM,
        exit_taxiway=body.exitTaxiway,
        confidence=body.confidence,
        source=body.source,
        calibrated=body.calibrated,
        bbox_snapshot=body.bboxSnapshot,
        timeline=body.timeline,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize_flight(row)


# --- Hazard Alerts & Immutable Audit Trail ---


@app.get("/api/alerts")
def list_alerts(
    category: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    q = db.query(HazardAlertModel)
    if category:
        q = q.filter(HazardAlertModel.category == category)
    if status_filter:
        q = q.filter(HazardAlertModel.status == status_filter)
    rows = q.order_by(desc(HazardAlertModel.last_triggered_at)).all()
    return [serialize_alert(r) for r in rows]


@app.post("/api/alerts", status_code=status.HTTP_201_CREATED)
def create_alert(
    body: AlertCreate,
    db: Session = Depends(get_db),
    actor: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    dedupe_key = body.dedupeKey or f"{body.category}:{body.sector}"
    now = datetime.now(timezone.utc)
    recent = (
        db.query(HazardAlertModel)
        .filter(
            HazardAlertModel.dedupe_key == dedupe_key,
            HazardAlertModel.status != "Resolved",
        )
        .order_by(desc(HazardAlertModel.last_triggered_at))
        .first()
    )
    if recent is not None:
        recent_dt = recent.last_triggered_at
        if recent_dt.tzinfo is None:
            recent_dt = recent_dt.replace(tzinfo=timezone.utc)
        if (now - recent_dt).total_seconds() < 30.0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Alert suppressed by 30s deduplication cooldown.",
            )

    aid = body.id or f"hz-{uuid.uuid4().hex[:10]}"
    row = HazardAlertModel(
        id=aid,
        timestamp_utc=body.timestampUtc,
        category=body.category,
        title=body.title,
        description=body.description,
        severity=body.severity,
        status="Open",
        sector=body.sector,
        coordinates=body.coordinates,
        confidence=body.confidence,
        source=body.source,
        dedupe_key=dedupe_key,
        last_triggered_at=now,
        updated_at_utc=body.timestampUtc,
    )
    row.audit_events.append(
        AlertAuditEventModel(
            timestamp_utc=body.timestampUtc,
            actor=actor,
            action="Alert created",
            note=f"{body.category} ({body.severity})",
        )
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize_alert(row)


@app.patch("/api/alerts/{alert_id}/status")
def transition_alert_status(
    alert_id: str,
    body: AlertStatusTransitionRequest,
    db: Session = Depends(get_db),
    actor: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    row = db.get(HazardAlertModel, alert_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found.")

    allowed = ALLOWED_ALERT_TRANSITIONS.get(row.status, set())
    if body.nextStatus not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid transition from {row.status} to {body.nextStatus}.",
        )

    note = (body.note or "").strip()
    if body.nextStatus == "Resolved" and not note:
        raise HTTPException(
            status_code=400,
            detail="A brief resolution note is required before resolving an alert.",
        )
    if row.status == "Resolved" and body.nextStatus == "Open" and not body.confirmReopen:
        raise HTTPException(
            status_code=400,
            detail="Confirmation is required to reopen a resolved alert.",
        )

    prev_status = row.status
    now_hhmm = utc_hhmmss()
    row.status = body.nextStatus
    row.updated_at_utc = now_hhmm
    if body.nextStatus == "Open":
        row.dispatched_unit = None
    elif body.nextStatus == "Dispatched" and not row.dispatched_unit:
        row.dispatched_unit = "Wildlife-2" if row.category == "Wildlife" else "OPS-Unit 1"

    row.audit_events.append(
        AlertAuditEventModel(
            timestamp_utc=now_hhmm,
            actor=body.actor or actor,
            action=f"{prev_status} → {body.nextStatus}",
            note=note or (f"Assigned {row.dispatched_unit}" if body.nextStatus == "Dispatched" else None),
        )
    )
    db.commit()
    db.refresh(row)
    return serialize_alert(row)


# --- Turnarounds ---


@app.get("/api/turnarounds")
def list_turnarounds(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return [serialize_turnaround(t) for t in db.query(TurnaroundModel).all()]


@app.patch("/api/turnarounds/{turnaround_id}/advance")
def advance_turnaround(
    turnaround_id: str,
    db: Session = Depends(get_db),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    row = db.get(TurnaroundModel, turnaround_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Turnaround record not found.")
    milestones = [dict(m) for m in (row.milestones or [])]
    if not milestones:
        return serialize_turnaround(row)
    next_idx = min(len(milestones) - 1, row.current_step_index + 1)
    now_hhmm = utc_hhmmss()
    for i, m in enumerate(milestones):
        if i <= row.current_step_index:
            m["active"] = False
            m.setdefault("completedAtUtc", now_hhmm)
        elif i == next_idx:
            m["active"] = next_idx < len(milestones) - 1
            if next_idx == len(milestones) - 1:
                m["completedAtUtc"] = now_hhmm
        else:
            m["active"] = False
    row.milestones = milestones
    row.current_step_index = next_idx
    db.commit()
    db.refresh(row)
    return serialize_turnaround(row)


# --- Analytics Summary ---


@app.get("/api/analytics/summary")
def analytics_summary(
    runway: str | None = Query(default=None),
    source: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    fq = db.query(FlightRecordModel)
    aq = db.query(HazardAlertModel)
    if runway:
        fq = fq.filter(FlightRecordModel.runway == runway)
        aq = aq.filter(HazardAlertModel.sector.contains(runway))
    if source:
        fq = fq.filter(FlightRecordModel.source == source)
        aq = aq.filter(HazardAlertModel.source == source)

    flights = fq.all()
    alerts = aq.all()
    valid_rots = [f.rot_sec for f in flights if f.rot_sec > 0 and f.operation != "Incursion"]
    compliant = sum(1 for r in valid_rots if r <= 50.0)

    return {
        "totalMovements": len(flights),
        "avgRotSec": round(sum(valid_rots) / len(valid_rots), 2) if valid_rots else None,
        "p90RotSec": linear_percentile(valid_rots, 0.90),
        "maxRotSec": round(max(valid_rots), 2) if valid_rots else None,
        "slaCompliancePct": round((compliant / len(valid_rots)) * 100) if valid_rots else None,
        "compliantCount": compliant,
        "validRotCount": len(valid_rots),
        "operations": {
            "landings": sum(1 for f in flights if f.operation == "Landing"),
            "takeoffs": sum(1 for f in flights if f.operation == "Takeoff"),
            "incursions": sum(1 for f in flights if f.operation == "Incursion"),
        },
        "alerts": {
            "fod": sum(1 for a in alerts if a.category == "FOD"),
            "wildlife": sum(1 for a in alerts if a.category == "Wildlife"),
            "incursion": sum(1 for a in alerts if a.category == "Incursion"),
            "unresolved": sum(1 for a in alerts if a.status != "Resolved"),
        },
    }


# --- ADS-B Live Feed ---


@app.get("/api/adsb/nearby")
async def get_adsb_nearby() -> dict[str, Any]:
    return await fetch_nearby_adsb()


# --- Validated Video Upload & Media Serving ---


@app.post("/api/uploads/video", status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    filename = file.filename or "upload.mp4"
    header = await file.read(32)
    if not is_valid_video_upload(filename, header):
        raise HTTPException(
            status_code=400,
            detail="Invalid video file. Allowed containers: MP4, MOV, M4V, WebM with valid magic bytes.",
        )

    max_bytes = settings.max_upload_mb * 1024 * 1024
    rest = await file.read(max_bytes + 1)
    data = header + rest
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Video exceeds max upload size ({settings.max_upload_mb} MB).",
        )

    ext = Path(filename).suffix.lower()
    key = f"uploads/{uuid.uuid4().hex}{ext}"
    storage.put_bytes(key, data, content_type=file.content_type or "video/mp4")
    return {"key": key, "sizeBytes": len(data), "storage": storage.backend_name}


@app.get("/api/media/{key:path}")
def get_media(key: str) -> Response:
    try:
        found = storage.get_bytes(key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if found is None:
        raise HTTPException(status_code=404, detail="Media object not found.")
    data, ctype = found
    return Response(content=data, media_type=ctype)


# --- Stream Endpoint (Honest 503 When No Camera Is Attached) ---


@app.get("/api/stream")
@app.get("/api/stream/{runway_id}")
def video_stream(runway_id: str = "RWY 27L") -> Response:
    raise HTTPException(
        status_code=503,
        detail=(
            f"No live RTSP/camera worker attached for {runway_id}. "
            "Start the cv-worker container with RTSP_URL and MODEL_PATH, or use Local Video CV mode."
        ),
    )


# --- Telemetry Ingest + WebSocket Broadcast ---


@app.post("/api/telemetry/ingest", status_code=status.HTTP_202_ACCEPTED)
async def ingest_telemetry(
    body: TelemetryIngestRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_operator_auth),
) -> dict[str, Any]:
    risk = body.risk or {}
    db.add(
        TelemetrySampleModel(
            runway_id=body.runway,
            latency_ms=body.latencyMs,
            fps=body.fps,
            surface_count=int(risk.get("surfaceAircraftCount", 0)),
            airborne_count=int(risk.get("airborneAircraftCount", 0)),
            risk_level=str(risk.get("level", "CLEAR")),
            camera_ok=body.cameraOk,
        )
    )
    db.commit()
    metrics.record_telemetry(body.runway, body.latencyMs, body.fps, len(body.activeTracks))
    await hub.broadcast(body.runway, body.model_dump())
    return {"accepted": True, "wsClients": hub.client_count}


@app.websocket("/ws/telemetry")
async def ws_telemetry_all(ws: WebSocket) -> None:
    await hub.connect("*", ws)
    try:
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        await hub.disconnect("*", ws)


@app.websocket("/ws/telemetry/{runway_id}")
async def ws_telemetry_runway(ws: WebSocket, runway_id: str) -> None:
    await hub.connect(runway_id, ws)
    try:
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        await hub.disconnect(runway_id, ws)


def _resolve_frontend_dist() -> Path | None:
    if not settings.serve_frontend and not settings.frontend_dist_dir:
        return None
    if settings.frontend_dist_dir:
        cand = Path(settings.frontend_dist_dir)
        return cand if (cand / "index.html").is_file() else None
    repo_dist = Path(__file__).resolve().parents[2] / "dist"
    return repo_dist if (repo_dist / "index.html").is_file() else None


_DIST_DIR = _resolve_frontend_dist()
if _DIST_DIR is not None:
    _ASSETS_DIR = _DIST_DIR / "assets"
    if _ASSETS_DIR.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_ASSETS_DIR)), name="frontend_assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str) -> Response:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found.")
        candidate = (_DIST_DIR / full_path).resolve()
        dist_root = _DIST_DIR.resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(dist_root):
            return FileResponse(candidate)
        return FileResponse(dist_root / "index.html")
