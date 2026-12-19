"""Forecast intervals: conformalized LightGBM quantile regression (CQR) for P10 and P90.

1. Split the training rows in time: the first part fits the P10/P90 quantile models, the
   last ``inner_holdout_fraction`` (after a 24h gap) is held out for calibration.
2. Quantile models alone are usually too narrow on new data. On the calibration rows we
   measure how far true values fall outside the band (the conformity score) and widen
   the band by the matching quantile of those scores, which gives ~80% coverage on data
   that behaves like the calibration window (Romano et al., 2019).

The quantile models learn the 24h *change* (how far the value may move from now) and the
current value is added back, which keeps the band anchored when a series shifts level.
:func:`band` widens the band when needed so it contains the point forecast (the point may
come from another family). The validation window is never used here.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from src.config import CONFIG
from src.training.models import lgbm_params
from src.training.targets import ModelTarget, anchor, clip, design_matrix

INTERVAL_FILE = "intervals.joblib"
_TOLERANCE = 1e-6


class IntervalModel:
    """Calibrated P10/P90 band for one single-column regression target."""

    def __init__(self, target: ModelTarget, features: list[str]) -> None:
        if target.kind != "regression":
            raise ValueError(f"intervals are only built for regression targets, not {target.name}")
        self.target = target
        self.features = list(features)
        self.quantiles = CONFIG.training.interval_quantiles
        self.margin = 0.0

    def _raw(self, frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        x = design_matrix(frame, self.features)
        current = anchor(self.target, frame)[:, 0]
        lower, upper = (current + m.predict(x) for m in self.models)
        return np.minimum(lower, upper), np.maximum(lower, upper)

    def fit(self, frame: pd.DataFrame, rows: pd.Index) -> IntervalModel:
        """Fit quantile models on the early training rows, calibrate on the latest ones."""
        cfg = CONFIG.training
        rows = pd.Index(sorted(rows))
        n_calibration = max(1, int(len(rows) * cfg.inner_holdout_fraction))
        fit_rows = rows[: len(rows) - n_calibration - CONFIG.features.horizon_h]
        calibration_rows = rows[len(rows) - n_calibration :]

        label = self.target.target_columns[0]
        change = (
            frame.loc[fit_rows, label].to_numpy(float)
            - anchor(self.target, frame.loc[fit_rows])[:, 0]
        )
        keep = np.isfinite(change)
        x = design_matrix(frame.loc[fit_rows[keep]], self.features)
        self.models = [
            LGBMRegressor(**lgbm_params(objective="quantile", alpha=q)).fit(x, change[keep])
            for q in self.quantiles
        ]

        lower, upper = self._raw(frame.loc[calibration_rows])
        y = frame.loc[calibration_rows, label].to_numpy(float)
        scores = np.maximum(lower - y, y - upper)
        scores = scores[np.isfinite(scores)]
        nominal = self.quantiles[1] - self.quantiles[0]
        level = min(1.0, math.ceil((len(scores) + 1) * nominal) / len(scores))
        margin = float(np.quantile(scores, level))
        # Zero-inflated targets (precipitation) give margins like -7e-7: floating-point noise
        # that would lift a 0 lower bound just above 0 and miss every dry hour.
        self.margin = 0.0 if abs(margin) < _TOLERANCE else margin
        return self

    def predict(self, frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        """Calibrated ``(lower, upper)`` for every row, clipped to the physical range."""
        lower, upper = self._raw(frame)
        lower = clip(self.target, lower - self.margin)
        upper = clip(self.target, upper + self.margin)
        floor = self.target.low
        if floor is not None:
            snap = CONFIG.training.interval_floor_snap
            lower = np.where(lower - floor < snap, floor, lower)
            upper = np.where(upper - floor < snap, floor, upper)
        return lower, upper


def band(point: np.ndarray, lower: np.ndarray, upper: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Widen ``[lower, upper]`` where needed so it contains the point forecast."""
    return np.minimum(lower, point), np.maximum(upper, point)


def coverage(truth: np.ndarray, lower: np.ndarray, upper: np.ndarray) -> dict[str, float]:
    """Share of true values inside the band, and the band's mean width."""
    keep = np.isfinite(truth) & np.isfinite(lower) & np.isfinite(upper)
    inside = (truth[keep] >= lower[keep] - _TOLERANCE) & (truth[keep] <= upper[keep] + _TOLERANCE)
    return {
        "coverage": float(inside.mean()),
        "mean_width": float(np.mean(upper[keep] - lower[keep])),
        "nominal": float(
            CONFIG.training.interval_quantiles[1] - CONFIG.training.interval_quantiles[0]
        ),
    }
