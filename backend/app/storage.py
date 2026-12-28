"""Object storage adapter: MinIO / S3 via boto3, with safe local-disk fallback."""

from __future__ import annotations

import mimetypes
from pathlib import Path

from .config import settings
from .security import sanitize_storage_key


class ObjectStorage:
    def __init__(self) -> None:
        self.local_root = Path(settings.local_storage_dir).resolve()
        self.local_root.mkdir(parents=True, exist_ok=True)
        self._s3 = None
        if settings.s3_endpoint_url and settings.s3_access_key and settings.s3_secret_key:
            try:
                import boto3

                self._s3 = boto3.client(
                    "s3",
                    endpoint_url=settings.s3_endpoint_url,
                    aws_access_key_id=settings.s3_access_key,
                    aws_secret_access_key=settings.s3_secret_key,
                    region_name=settings.s3_region,
                )
            except Exception:
                self._s3 = None

    @property
    def backend_name(self) -> str:
        return "s3_minio" if self._s3 is not None else "local_disk"

    def ensure_bucket(self) -> None:
        if self._s3 is None:
            return
        try:
            self._s3.head_bucket(Bucket=settings.s3_bucket)
        except Exception:
            try:
                self._s3.create_bucket(Bucket=settings.s3_bucket)
            except Exception:
                pass

    def put_bytes(self, key: str, data: bytes, content_type: str | None = None) -> str:
        safe_key = sanitize_storage_key(key)
        ctype = content_type or mimetypes.guess_type(safe_key)[0] or "application/octet-stream"
        if self._s3 is not None:
            self._s3.put_object(
                Bucket=settings.s3_bucket,
                Key=safe_key,
                Body=data,
                ContentType=ctype,
            )
            return safe_key
        dest = (self.local_root / safe_key).resolve()
        if not str(dest).startswith(str(self.local_root)):
            raise ValueError("Resolved path escapes storage root.")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return safe_key

    def get_bytes(self, key: str) -> tuple[bytes, str] | None:
        safe_key = sanitize_storage_key(key)
        ctype = mimetypes.guess_type(safe_key)[0] or "application/octet-stream"
        if self._s3 is not None:
            try:
                obj = self._s3.get_object(Bucket=settings.s3_bucket, Key=safe_key)
                return obj["Body"].read(), obj.get("ContentType", ctype)
            except Exception:
                return None
        src = (self.local_root / safe_key).resolve()
        if not str(src).startswith(str(self.local_root)) or not src.is_file():
            return None
        return src.read_bytes(), ctype


storage = ObjectStorage()
