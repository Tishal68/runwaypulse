"""Initial RunwayPulse schema (PostgreSQL/TimescaleDB hypertable + SQLite compatible).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-28
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "runway_configs",
        sa.Column("runway_id", sa.String(32), primary_key=True),
        sa.Column("heading_deg", sa.Integer(), nullable=False, server_default="271"),
        sa.Column("roi_polygon", sa.JSON(), nullable=False),
        sa.Column("tdz_line", sa.JSON(), nullable=False),
        sa.Column("confidence_threshold", sa.Float(), nullable=False, server_default="0.32"),
        sa.Column("nms_iou_threshold", sa.Float(), nullable=False, server_default="0.42"),
        sa.Column("incursion_confirm_frames", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("stream_source", sa.String(512), nullable=True),
        sa.Column("control_points", sa.JSON(), nullable=True),
        sa.Column("homography_matrix", sa.JSON(), nullable=True),
        sa.Column("reprojection_rmse_m", sa.Float(), nullable=True),
        sa.Column("is_calibrated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("ref_lat", sa.Float(), nullable=True),
        sa.Column("ref_lon", sa.Float(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "flight_records",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("timestamp_utc", sa.String(16), nullable=False, index=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column("track_id", sa.String(32), nullable=False, index=True),
        sa.Column("callsign", sa.String(32), nullable=False, index=True),
        sa.Column("icao_hex", sa.String(16), nullable=True),
        sa.Column("aircraft_type", sa.String(64), nullable=False),
        sa.Column("runway", sa.String(32), nullable=False, index=True),
        sa.Column("operation", sa.String(32), nullable=False, index=True),
        sa.Column("touchdown_quality", sa.String(24), nullable=False),
        sa.Column("rot_sec", sa.Float(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("max_speed_kt", sa.Integer(), nullable=False),
        sa.Column("tdz_offset_m", sa.Integer(), nullable=False),
        sa.Column("exit_taxiway", sa.String(32), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("source", sa.String(24), nullable=False, index=True),
        sa.Column("calibrated", sa.Boolean(), nullable=False),
        sa.Column("snapshot_key", sa.String(256), nullable=True),
        sa.Column("bbox_snapshot", sa.JSON(), nullable=False),
        sa.Column("timeline", sa.JSON(), nullable=False),
    )

    op.create_table(
        "hazard_alerts",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("timestamp_utc", sa.String(16), nullable=False),
        sa.Column("category", sa.String(32), nullable=False, index=True),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, index=True),
        sa.Column("sector", sa.String(64), nullable=False, index=True),
        sa.Column("coordinates", sa.String(96), nullable=False),
        sa.Column("size_cm", sa.String(32), nullable=True),
        sa.Column("count_label", sa.String(48), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("image_key", sa.String(256), nullable=True),
        sa.Column("dispatched_unit", sa.String(64), nullable=True),
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("dedupe_key", sa.String(128), nullable=False, index=True),
        sa.Column("last_triggered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at_utc", sa.String(16), nullable=False),
    )

    op.create_table(
        "alert_audit_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("alert_id", sa.String(64), sa.ForeignKey("hazard_alerts.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("timestamp_utc", sa.String(16), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("actor", sa.String(64), nullable=False),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
    )

    op.create_table(
        "turnarounds",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("flight_number", sa.String(24), nullable=False),
        sa.Column("aircraft_type", sa.String(48), nullable=False),
        sa.Column("gate", sa.String(24), nullable=False),
        sa.Column("origin", sa.String(8), nullable=False),
        sa.Column("destination", sa.String(8), nullable=False),
        sa.Column("arrived_utc", sa.String(16), nullable=False),
        sa.Column("tobt_remaining_sec", sa.Integer(), nullable=False),
        sa.Column("current_step_index", sa.Integer(), nullable=False),
        sa.Column("milestones", sa.JSON(), nullable=False),
        sa.Column("ground_handler", sa.String(64), nullable=False),
        sa.Column("source", sa.String(24), nullable=False),
    )

    op.create_table(
        "telemetry_samples",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column("runway_id", sa.String(32), nullable=False, index=True),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("fps", sa.Float(), nullable=False),
        sa.Column("surface_count", sa.Integer(), nullable=False),
        sa.Column("airborne_count", sa.Integer(), nullable=False),
        sa.Column("risk_level", sa.String(24), nullable=False),
        sa.Column("camera_ok", sa.Boolean(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("telemetry_samples")
    op.drop_table("turnarounds")
    op.drop_table("alert_audit_events")
    op.drop_table("hazard_alerts")
    op.drop_table("flight_records")
    op.drop_table("runway_configs")
