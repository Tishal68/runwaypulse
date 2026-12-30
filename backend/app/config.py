"""Typed backend configuration driven by environment variables."""

from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "RunwayPulse API"
    app_version: str = "0.3.0"
    environment: str = "development"

    # Database: SQLite by default for zero-Docker dev; PostgreSQL+TimescaleDB in Docker Compose
    database_url: str = "sqlite:///./backend/runwaypulse.db"

    # CORS allowlist (comma-separated origins) + optional regex (e.g., https://.*\.vercel\.app)
    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:4173,http://127.0.0.1:4173,"
        "http://localhost:5173,http://127.0.0.1:5173,"
        "https://runwaypulse.ai.studio"
    )
    cors_origin_regex: str = (
        r"^https://([a-zA-Z0-9-]+\.)*"
        r"(ai\.studio|scf\.usercontent\.goog|googleusercontent\.com|run\.app|vercel\.app|netlify\.app|github\.io)$"
        r"|^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    )

    # Optional API key guarding mutating endpoints (leave empty for local dev)
    api_key: str = ""

    # Explicit opt-in demo seed (never silently seeds fake Heathrow data in production)
    seed_demo_data: bool = False

    # MinIO / S3 object storage (falls back cleanly to local_storage_dir if unset)
    s3_endpoint_url: str = ""
    s3_access_key: str = ""
    s3_secret_key: str = ""
    s3_bucket: str = "runwaypulse-evidence"
    s3_region: str = "us-east-1"
    local_storage_dir: str = "./backend/storage"

    # Uploads
    max_upload_mb: int = 250

    # Optional CV model / SAHI settings (set MODEL_URL to auto-download ONNX weights in cloud deploys)
    model_path: str = ""
    general_model_path: str = ""
    model_url: str = ""
    enable_sahi: bool = True
    sahi_slice_size: int = 640
    sahi_overlap: float = 0.2

    # Serve built Vite SPA from ../dist when present (for unified single-container cloud deploys)
    serve_frontend: bool = False
    frontend_dist_dir: str = ""

    # Optional ADS-B enrichment: disabled | dump1090 | opensky
    adsb_mode: str = "disabled"
    adsb_dump1090_url: str = "http://localhost:8080/data/aircraft.json"
    adsb_opensky_url: str = "https://opensky-network.org/api/states/all"
    adsb_airport_lat: float = 51.4700
    adsb_airport_lon: float = -0.4543
    adsb_radius_km: float = 12.0

    # Telemetry staleness
    telemetry_stale_sec: float = 5.0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
