"""Seed default runway configs and optional opt-in demo data (only when SEED_DEMO_DATA=true)."""

from __future__ import annotations

from sqlalchemy.orm import Session

from .models import AlertAuditEventModel, FlightRecordModel, HazardAlertModel, RunwayConfig, TurnaroundModel


def ensure_default_runways(db: Session) -> None:
    defaults = [
        RunwayConfig(
            runway_id="RWY 27L",
            heading_deg=271,
            roi_polygon=[
                {"x": 100, "y": 320},
                {"x": 900, "y": 320},
                {"x": 960, "y": 500},
                {"x": 40, "y": 500},
            ],
            tdz_line={"x1": 540, "y1": 320, "x2": 510, "y2": 500},
        ),
        RunwayConfig(
            runway_id="RWY 09R",
            heading_deg=91,
            roi_polygon=[
                {"x": 483, "y": 134},
                {"x": 510, "y": 134},
                {"x": 712, "y": 512},
                {"x": 284, "y": 512},
            ],
            tdz_line={"x1": 410, "y1": 266, "x2": 583, "y2": 266},
        ),
    ]
    for cfg in defaults:
        if db.get(RunwayConfig, cfg.runway_id) is None:
            db.add(cfg)
    db.commit()


def seed_demo_records_if_empty(db: Session) -> None:
    if db.query(FlightRecordModel).count() == 0:
        db.add(
            FlightRecordModel(
                id="demo-flt-101",
                timestamp_utc="09:42:18",
                track_id="AC-01",
                callsign="DEMO101",
                aircraft_type="B777-300ER",
                runway="RWY 27L",
                operation="Landing",
                touchdown_quality="Smooth",
                rot_sec=46.2,
                status="Cleared",
                max_speed_kt=146,
                tdz_offset_m=392,
                exit_taxiway="A5",
                confidence=0.97,
                source="demo",
                calibrated=False,
                bbox_snapshot={"x": 43, "y": 40, "w": 14, "h": 9.5},
                timeline=[{"timeUtc": "09:42:18", "label": "Demo record", "detail": "Opt-in demo seed.", "severity": "normal"}],
            )
        )
    if db.query(HazardAlertModel).count() == 0:
        alert = HazardAlertModel(
            id="demo-hz-101",
            timestamp_utc="09:41:06",
            category="FOD",
            title="Demo metallic fragment on shoulder",
            description="Seeded only because SEED_DEMO_DATA=true.",
            severity="Critical",
            status="Open",
            sector="RWY 27L · Sector B3",
            coordinates="51.4704° N, 0.4619° W",
            confidence=0.94,
            source="demo",
            dedupe_key="FOD:RWY 27L · Sector B3",
            updated_at_utc="09:41:06",
        )
        alert.audit_events.append(
            AlertAuditEventModel(timestamp_utc="09:41:06", actor="system", action="Alert created", note="Demo seed")
        )
        db.add(alert)
    if db.query(TurnaroundModel).count() == 0:
        db.add(
            TurnaroundModel(
                id="demo-ta-1",
                flight_number="DEMO101",
                aircraft_type="B777-300ER",
                gate="Stand 242",
                origin="JFK",
                destination="LHR",
                arrived_utc="09:12:00",
                tobt_remaining_sec=1200,
                current_step_index=1,
                ground_handler="Demo Ground Ops",
                source="demo",
                milestones=[
                    {"key": "chocks_on", "label": "Chocks On", "completedAtUtc": "09:12:00"},
                    {"key": "jetbridge_docked", "label": "Jetbridge Docked", "active": True},
                    {"key": "refueling", "label": "Refueling"},
                    {"key": "baggage_catering", "label": "Baggage & Catering"},
                    {"key": "boarding", "label": "Boarding"},
                    {"key": "pushback", "label": "Pushback"},
                ],
            )
        )
    db.commit()
