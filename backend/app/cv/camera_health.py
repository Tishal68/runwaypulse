"""Camera health & tamper diagnostics (meta-monitoring for airside CCTV feeds).

Detects:
  - Frozen frames (zero MAE against previous frame)
  - Lens blur / rain occlusion (discrete Laplacian variance)
  - Dark / night exposure loss or bright glare blowout
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class CameraHealthReport:
    ok: bool
    frozen: bool
    blurred: bool
    low_light: bool
    overexposed: bool
    sharpness_score: float
    mean_luma: float
    frame_delta: float | None
    issues: list[str]

    def to_dict(self) -> dict:
        return {
            "ok": self.ok,
            "frozen": self.frozen,
            "blurred": self.blurred,
            "lowLight": self.low_light,
            "overexposed": self.overexposed,
            "sharpnessScore": round(self.sharpness_score, 2),
            "meanLuma": round(self.mean_luma, 1),
            "frameDelta": round(self.frame_delta, 3) if self.frame_delta is not None else None,
            "issues": self.issues,
        }


def _laplacian_variance(gray: np.ndarray) -> float:
    if gray.shape[0] < 3 or gray.shape[1] < 3:
        return 0.0
    lap = (
        -4.0 * gray[1:-1, 1:-1]
        + gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
    )
    return float(np.var(lap))


def evaluate_camera_frame(
    gray_frame: np.ndarray,
    prev_gray_frame: np.ndarray | None = None,
    blur_threshold: float = 25.0,
    low_light_threshold: float = 22.0,
    overexposed_threshold: float = 238.0,
    frozen_mae_threshold: float = 0.05,
) -> CameraHealthReport:
    gray = np.asarray(gray_frame, dtype=np.float32)
    mean_luma = float(np.mean(gray))
    sharpness = _laplacian_variance(gray)

    frame_delta: float | None = None
    frozen = False
    if prev_gray_frame is not None and prev_gray_frame.shape == gray.shape:
        frame_delta = float(np.mean(np.abs(gray - np.asarray(prev_gray_frame, dtype=np.float32))))
        frozen = frame_delta <= frozen_mae_threshold

    blurred = sharpness < blur_threshold
    low_light = mean_luma < low_light_threshold
    overexposed = mean_luma > overexposed_threshold

    issues: list[str] = []
    if frozen:
        issues.append("Camera feed frozen (near-zero frame delta)")
    if blurred:
        issues.append("Low sharpness (possible blur, fog, or rain occlusion)")
    if low_light:
        issues.append("Severe underexposure / low-light loss")
    if overexposed:
        issues.append("Severe overexposure / glare saturation")

    return CameraHealthReport(
        ok=len(issues) == 0,
        frozen=frozen,
        blurred=blurred,
        low_light=low_light,
        overexposed=overexposed,
        sharpness_score=sharpness,
        mean_luma=mean_luma,
        frame_delta=frame_delta,
        issues=issues,
    )
