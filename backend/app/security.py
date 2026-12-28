"""Backend security helpers: optional API key auth, CSV CWE-1236 defense, magic-byte upload check."""

from __future__ import annotations

import secrets
from pathlib import Path

from fastapi import Header, HTTPException, status

from .config import settings

# Magic-byte signatures for allowed video containers
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v"}


def require_operator_auth(x_api_key: str | None = Header(default=None)) -> str:
    """Enforce X-API-Key header on mutating routes when API_KEY is configured."""
    if not settings.api_key:
        return "dev-operator"
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.api_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header.",
        )
    return "api-key-operator"


def csv_safe_cell(value: object) -> str:
    raw = "" if value is None else str(value)
    # Neutralize spreadsheet formula injection (CWE-1236)
    if raw and raw[0] in ("=", "+", "-", "@", "\t", "\r"):
        raw = "'" + raw
    if any(ch in raw for ch in ('"', ",", "\n", "\r")):
        return '"' + raw.replace('"', '""') + '"'
    return raw


def is_valid_video_upload(filename: str, header_bytes: bytes) -> bool:
    ext = Path(filename).suffix.lower()
    if ext not in VIDEO_EXTENSIONS:
        return False
    if len(header_bytes) < 12:
        return False
    # MP4 / MOV / M4V ISO BMFF: bytes 4..8 == b'ftyp'
    if ext in {".mp4", ".mov", ".m4v"}:
        return header_bytes[4:8] == b"ftyp"
    # WebM / EBML magic header
    if ext == ".webm":
        return header_bytes[:4] == b"\x1a\x45\xdf\xa3"
    return False


def sanitize_storage_key(key: str) -> str:
    """Prevent path traversal when serving or storing media keys."""
    if not key or ".." in key or key.startswith("/") or key.startswith("\\") or "\x00" in key:
        raise ValueError("Unsafe storage key.")
    return key
