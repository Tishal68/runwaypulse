"""Pydantic v2 API schemas matching RunwayPulse frontend contracts."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

RunwayId = Literal["RWY 27L", "RWY 09R"]
AlertStatus = Literal["Open", "Acknowledged", "Dispatched", "Resolved"]
DataSource = Literal["demo", "local_cv", "backend"]


class ControlPointPair(BaseModel):
    image_xy: tuple[float, float]
    world_xy_m: tuple[float, float]


class HomographyCalibrationRequest(BaseModel):
    points: list[ControlPointPair] = Field(..., min_length=4, max_length=16)
    ref_lat: float | None = Field(default=None, ge=-90, le=90)
    ref_lon: float | None = Field(default=None, ge=-180, le=180)


class RunwayConfigUpdate(BaseModel):
    heading_deg: int | None = Field(default=None, ge=0, le=359)
    roi_polygon: list[dict[str, float]] | None = None
    tdz_line: dict[str, float] | None = None
    confidence_threshold: float | None = Field(default=None, ge=0.15, le=0.85)
    nms_iou_threshold: float | None = Field(default=None, ge=0.2, le=0.75)
    incursion_confirm_frames: int | None = Field(default=None, ge=2, le=8)
    stream_source: str | None = Field(default=None, max_length=512)


class FlightCreate(BaseModel):
    id: str | None = None
    timestampUtc: str
    trackId: str
    callsign: str
    icaoHex: str | None = None
    aircraftType: str
    runway: str
    operation: Literal["Landing", "Takeoff", "Incursion"]
    touchdownQuality: Literal["Smooth", "Firm", "Long", "N/A"] = "N/A"
    rotSec: float = Field(ge=0)
    status: Literal["Cleared", "Alert", "Flagged"] = "Cleared"
    maxSpeedKt: int = Field(default=0, ge=0, le=400)
    tdzOffsetM: int = Field(default=0, ge=0)
    exitTaxiway: str = "ROI Exit"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source: DataSource = "backend"
    calibrated: bool = False
    bboxSnapshot: dict[str, float] = Field(default_factory=dict)
    timeline: list[dict[str, Any]] = Field(default_factory=list)


class AlertCreate(BaseModel):
    id: str | None = None
    timestampUtc: str
    category: Literal["FOD", "Wildlife", "Incursion"]
    title: str = Field(min_length=1, max_length=180)
    description: str = ""
    severity: Literal["Low", "Medium", "Critical"] = "Medium"
    sector: str = Field(min_length=1, max_length=64)
    coordinates: str = ""
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source: DataSource = "backend"
    dedupeKey: str | None = None


class AlertStatusTransitionRequest(BaseModel):
    nextStatus: AlertStatus
    note: str | None = Field(default=None, max_length=500)
    confirmReopen: bool = False
    actor: str = Field(default="operator", max_length=64)


class TelemetryIngestRequest(BaseModel):
    runway: str
    latencyMs: float = Field(default=0.0, ge=0.0)
    fps: float = Field(default=0.0, ge=0.0)
    activeTracks: list[dict[str, Any]] = Field(default_factory=list)
    lastRotSec: float | None = None
    risk: dict[str, Any] | None = None
    event: dict[str, Any] | None = None
    cameraOk: bool = True
