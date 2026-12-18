"""Scoring shared by the baseline and the Phase 3 models: RMSE, MAE, R² and angular error."""

from __future__ import annotations

import numpy as np
import numpy.typing as npt
from pydantic import BaseModel

ArrayLike = npt.ArrayLike

# Target column -> (user-facing metric, unit). Wind direction is scored in degrees.
SCORED_TARGETS: dict[str, tuple[str, str]] = {
    "aqi": ("aqi", "US AQI"),
    "temperature_c": ("temperature", "°C"),
    "precipitation_mm": ("precipitation", "mm/h"),
    "rain": ("precipitation", "probability 0-1"),
    "humidity_pct": ("humidity", "%"),
    "uv_index": ("uv", "UV index"),
    "wind_speed_kmh": ("wind", "km/h"),
    "wind_direction_deg": ("wind", "°"),
}


class TargetScore(BaseModel):
    """Scores for one target column on one evaluation window."""

    metric: str
    target: str
    unit: str
    n: int
    rmse: float
    mae: float
    # None where R² is not defined (constant truth, or angles).
    r2: float | None
    # Share of scored rows whose true value was gap-filled rather than measured.
    imputed_share: float | None = None


def _paired(y_true: ArrayLike, y_pred: ArrayLike) -> tuple[np.ndarray, np.ndarray]:
    true = np.asarray(y_true, dtype=float)
    pred = np.asarray(y_pred, dtype=float)
    if true.shape != pred.shape:
        raise ValueError("y_true and y_pred must have the same shape")
    keep = np.isfinite(true) & np.isfinite(pred)
    if not keep.any():
        raise ValueError("no rows where both y_true and y_pred are finite")
    return true[keep], pred[keep]


def regression_scores(y_true: ArrayLike, y_pred: ArrayLike) -> dict[str, float | int | None]:
    """``n``, ``rmse``, ``mae`` and ``r2`` over rows where both values are finite."""
    true, pred = _paired(y_true, y_pred)
    err = pred - true
    total = float(np.sum((true - true.mean()) ** 2))
    r2 = None if total == 0 else 1 - float(np.sum(err**2)) / total
    return {
        "n": int(true.size),
        "rmse": float(np.sqrt(np.mean(err**2))),
        "mae": float(np.mean(np.abs(err))),
        "r2": r2,
    }


def angle_deg(sin: ArrayLike, cos: ArrayLike) -> np.ndarray:
    """Direction in degrees [0, 360) from its sin/cos components."""
    return np.degrees(np.arctan2(np.asarray(sin, float), np.asarray(cos, float))) % 360


def angular_error_deg(true_deg: ArrayLike, pred_deg: ArrayLike) -> np.ndarray:
    """Smallest absolute difference between two directions, in degrees [0, 180]."""
    diff = np.abs(np.asarray(true_deg, float) - np.asarray(pred_deg, float)) % 360
    return np.minimum(diff, 360 - diff)


def angular_scores(true_deg: ArrayLike, pred_deg: ArrayLike) -> dict[str, float | int | None]:
    """``n``, ``rmse`` and ``mae`` of the angular error in degrees; ``r2`` is None."""
    true, pred = _paired(true_deg, pred_deg)
    err = angular_error_deg(true, pred)
    return {
        "n": int(true.size),
        "rmse": float(np.sqrt(np.mean(err**2))),
        "mae": float(np.mean(err)),
        "r2": None,
    }


def score_target(
    target: str, y_true: ArrayLike, y_pred: ArrayLike, imputed: ArrayLike | None = None
) -> TargetScore:
    """Score one target column; ``wind_direction_deg`` uses angular error."""
    metric, unit = SCORED_TARGETS[target]
    scorer = angular_scores if target == "wind_direction_deg" else regression_scores
    imputed_share = None
    if imputed is not None:
        true = np.asarray(y_true, float)
        pred = np.asarray(y_pred, float)
        mask = np.isfinite(true) & np.isfinite(pred)
        imputed_share = float(np.asarray(imputed, bool)[mask].mean())
    return TargetScore(
        metric=metric,
        target=target,
        unit=unit,
        imputed_share=imputed_share,
        **scorer(y_true, y_pred),
    )
