"""Relational & time-series ORM models for RunwayPulse."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class RunwayConfig(Base):
    __tablename__ = "runway_configs"

    runway_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    heading_deg: Mapped[int] = mapped_column(Integer, default=271)
    roi_polygon: Mapped[list] = mapped_column(JSON, default=list)
    tdz_line: Mapped[dict] = mapped_column(JSON, default=dict)
    confidence_threshold: Mapped[float] = mapped_column(Float, default=0.32)
    nms_iou_threshold: Mapped[float] = mapped_column(Float, default=0.42)
    incursion_confirm_frames: Mapped[int] = mapped_column(Integer, default=3)
    stream_source: Mapped[str | None] = mapped_column(String(512), nullable=True)

    # 4-point homography calibration (pixel -> runway meters)
    control_points: Mapped[list | None] = mapped_column(JSON, nullable=True)
    homography_matrix: Mapped[list | None] = mapped_column(JSON, nullable=True)
    reprojection_rmse_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_calibrated: Mapped[bool] = mapped_column(Boolean, default=False)
    ref_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    ref_lon: Mapped[float | None] = mapped_column(Float, nullable=True)

    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class FlightRecordModel(Base):
    __tablename__ = "flight_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    timestamp_utc: Mapped[str] = mapped_column(String(16), index=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, index=True)
    track_id: Mapped[str] = mapped_column(String(32), index=True)
    callsign: Mapped[str] = mapped_column(String(32), index=True)
    icao_hex: Mapped[str | None] = mapped_column(String(16), nullable=True)
    aircraft_type: Mapped[str] = mapped_column(String(64))
    runway: Mapped[str] = mapped_column(String(32), index=True)
    operation: Mapped[str] = mapped_column(String(32), index=True)
    touchdown_quality: Mapped[str] = mapped_column(String(24), default="N/A")
    rot_sec: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(24), default="Cleared")
    max_speed_kt: Mapped[int] = mapped_column(Integer, default=0)
    tdz_offset_m: Mapped[int] = mapped_column(Integer, default=0)
    exit_taxiway: Mapped[str] = mapped_column(String(32), default="ROI Exit")
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    source: Mapped[str] = mapped_column(String(24), default="backend", index=True)
    calibrated: Mapped[bool] = mapped_column(Boolean, default=False)
    snapshot_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    bbox_snapshot: Mapped[dict] = mapped_column(JSON, default=dict)
    timeline: Mapped[list] = mapped_column(JSON, default=list)


class HazardAlertModel(Base):
    __tablename__ = "hazard_alerts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    timestamp_utc: Mapped[str] = mapped_column(String(16))
    category: Mapped[str] = mapped_column(String(32), index=True)
    title: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(24), default="Open", index=True)
    sector: Mapped[str] = mapped_column(String(64), index=True)
    coordinates: Mapped[str] = mapped_column(String(96), default="")
    size_cm: Mapped[str | None] = mapped_column(String(32), nullable=True)
    count_label: Mapped[str | None] = mapped_column(String(48), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    image_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    dispatched_unit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(String(24), default="backend")
    dedupe_key: Mapped[str] = mapped_column(String(128), index=True)
    last_triggered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at_utc: Mapped[str] = mapped_column(String(16))

    audit_events: Mapped[list[AlertAuditEventModel]] = relationship(
        back_populates="alert",
        cascade="all, delete-orphan",
        order_by="AlertAuditEventModel.id.asc()",
    )


class AlertAuditEventModel(Base):
    """Immutable append-only audit log for hazard triage actions."""

    __tablename__ = "alert_audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    alert_id: Mapped[str] = mapped_column(ForeignKey("hazard_alerts.id", ondelete="CASCADE"), index=True)
    timestamp_utc: Mapped[str] = mapped_column(String(16))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    actor: Mapped[str] = mapped_column(String(64), default="operator")
    action: Mapped[str] = mapped_column(String(64))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    alert: Mapped[HazardAlertModel] = relationship(back_populates="audit_events")


class TurnaroundModel(Base):
    __tablename__ = "turnarounds"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    flight_number: Mapped[str] = mapped_column(String(24))
    aircraft_type: Mapped[str] = mapped_column(String(48))
    gate: Mapped[str] = mapped_column(String(24))
    origin: Mapped[str] = mapped_column(String(8))
    destination: Mapped[str] = mapped_column(String(8))
    arrived_utc: Mapped[str] = mapped_column(String(16))
    tobt_remaining_sec: Mapped[int] = mapped_column(Integer, default=0)
    current_step_index: Mapped[int] = mapped_column(Integer, default=0)
    milestones: Mapped[list] = mapped_column(JSON, default=list)
    ground_handler: Mapped[str] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(String(24), default="backend")


class TelemetrySampleModel(Base):
    """Time-series telemetry table (promoted to TimescaleDB hypertable on PostgreSQL)."""

    __tablename__ = "telemetry_samples"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, index=True)
    runway_id: Mapped[str] = mapped_column(String(32), index=True)
    latency_ms: Mapped[float] = mapped_column(Float, default=0.0)
    fps: Mapped[float] = mapped_column(Float, default=0.0)
    surface_count: Mapped[int] = mapped_column(Integer, default=0)
    airborne_count: Mapped[int] = mapped_column(Integer, default=0)
    risk_level: Mapped[str] = mapped_column(String(24), default="CLEAR")
    camera_ok: Mapped[bool] = mapped_column(Boolean, default=True)
