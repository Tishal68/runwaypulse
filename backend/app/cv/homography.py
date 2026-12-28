"""4-point (or N-point) DLT Homography Calibration solver (pixel <-> runway meters).

Uses Direct Linear Transform via SVD in pure NumPy (no OpenCV required).
Rejects degenerate/collinear control points cleanly and computes reprojection RMSE in meters.
"""

from __future__ import annotations

import math
from typing import Sequence

import numpy as np


def solve_homography(
    image_points: Sequence[tuple[float, float]],
    world_points_m: Sequence[tuple[float, float]],
) -> tuple[list[list[float]], float]:
    """Compute 3x3 homography H mapping image (x, y) -> world runway (X_m, Y_m).

    Returns (matrix_3x3, reprojection_rmse_m).
    """
    if len(image_points) < 4 or len(image_points) != len(world_points_m):
        raise ValueError("Provide at least 4 matching (image_xy, world_xy_m) point pairs.")

    src = np.asarray(image_points, dtype=np.float64)
    dst = np.asarray(world_points_m, dtype=np.float64)

    # Guard against degenerate/collinear source or target configurations
    if np.linalg.matrix_rank(src - src.mean(axis=0)) < 2:
        raise ValueError("Control image points are collinear or degenerate.")
    if np.linalg.matrix_rank(dst - dst.mean(axis=0)) < 2:
        raise ValueError("Control world points are collinear or degenerate.")

    # Normalize points for numerical stability (Hartley normalization)
    def normalize(pts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        mean = pts.mean(axis=0)
        centered = pts - mean
        mean_dist = np.mean(np.linalg.norm(centered, axis=1))
        if mean_dist < 1e-9:
            raise ValueError("Degenerate control points.")
        scale = math.sqrt(2.0) / mean_dist
        t = np.array(
            [[scale, 0.0, -scale * mean[0]], [0.0, scale, -scale * mean[1]], [0.0, 0.0, 1.0]],
            dtype=np.float64,
        )
        hom = np.column_stack([pts, np.ones(len(pts))])
        norm = (t @ hom.T).T[:, :2]
        return norm, t

    src_n, t_src = normalize(src)
    dst_n, t_dst = normalize(dst)

    rows = []
    for (x, y), (u, v) in zip(src_n, dst_n):
        rows.append([-x, -y, -1.0, 0.0, 0.0, 0.0, u * x, u * y, u])
        rows.append([0.0, 0.0, 0.0, -x, -y, -1.0, v * x, v * y, v])
    a = np.asarray(rows, dtype=np.float64)

    _, _, vt = np.linalg.svd(a)
    h_norm = vt[-1].reshape(3, 3)
    h = np.linalg.inv(t_dst) @ h_norm @ t_src
    if abs(h[2, 2]) < 1e-12:
        raise ValueError("Singular homography matrix.")
    h = h / h[2, 2]

    # Measure reprojection RMSE in meters across all control points
    errors: list[float] = []
    matrix = h.tolist()
    for (ix, iy), (wx, wy) in zip(image_points, world_points_m):
        px, py = project_point(matrix, ix, iy)
        errors.append(math.hypot(px - wx, py - wy))
    rmse = math.sqrt(sum(e * e for e in errors) / len(errors))

    return matrix, round(rmse, 4)


def project_point(matrix_3x3: Sequence[Sequence[float]], x: float, y: float) -> tuple[float, float]:
    h = np.asarray(matrix_3x3, dtype=np.float64)
    vec = h @ np.array([x, y, 1.0], dtype=np.float64)
    if abs(vec[2]) < 1e-12:
        raise ValueError("Point lies on horizon / vanishes under homography.")
    return float(vec[0] / vec[2]), float(vec[1] / vec[2])


def speed_knots_from_meters(
    prev_xy_m: tuple[float, float], cur_xy_m: tuple[float, float], dt_sec: float
) -> float:
    if dt_sec <= 1e-6:
        return 0.0
    dist_m = math.hypot(cur_xy_m[0] - prev_xy_m[0], cur_xy_m[1] - prev_xy_m[1])
    speed_ms = dist_m / dt_sec
    return round(speed_ms * 1.943844, 1)
