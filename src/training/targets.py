"""What the models predict (8 model targets) and which columns they may use as inputs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np
import pandas as pd

from src.config import EXTRA_COLUMNS
from src.ingestion.features import TARGET_NAMES, target_name
from src.training.evaluate import angle_deg

Kind = Literal["regression", "classification", "direction"]


@dataclass(frozen=True)
class ModelTarget:
    """One registered model: its name, the base columns it predicts and how it is scored.

    ``name`` doubles as the scored target in :data:`src.training.evaluate.SCORED_TARGETS`.
    """

    name: str
    columns: tuple[str, ...]
    kind: Kind
    # Physical range used to clip predictions (None = unbounded on that side).
    low: float | None = None
    high: float | None = None

    @property
    def target_columns(self) -> tuple[str, ...]:
        """The 24h-ahead label columns this model learns."""
        return tuple(target_name(c) for c in self.columns)


MODEL_TARGETS: tuple[ModelTarget, ...] = (
    ModelTarget("aqi", ("aqi",), "regression", 0, 500),
    ModelTarget("temperature_c", ("temperature_c",), "regression"),
    ModelTarget("precipitation_mm", ("precipitation_mm",), "regression", 0, None),
    ModelTarget("rain", ("rain",), "classification", 0, 1),
    ModelTarget("humidity_pct", ("humidity_pct",), "regression", 0, 100),
    ModelTarget("uv_index", ("uv_index",), "regression", 0, None),
    ModelTarget("wind_speed_kmh", ("wind_speed_kmh",), "regression", 0, None),
    ModelTarget("wind_direction_deg", ("wind_dir_sin", "wind_dir_cos"), "direction", -1, 1),
)
TARGETS_BY_NAME: dict[str, ModelTarget] = {t.name: t for t in MODEL_TARGETS}

# Never model inputs: identifiers, labels, live-only extras (null in history), the
# discontinuous raw direction (its sin/cos are kept) and helper columns added by evaluation.
_EXCLUDED = {"city", "timestamp", "wind_direction_deg", *TARGET_NAMES, *EXTRA_COLUMNS}


def feature_columns(frame: pd.DataFrame) -> list[str]:
    """Numeric or boolean input columns, in a stable order. Every one is known at time t."""
    return [
        c
        for c in frame.columns
        if c not in _EXCLUDED
        and not c.startswith("target_")
        and (pd.api.types.is_numeric_dtype(frame[c]) or pd.api.types.is_bool_dtype(frame[c]))
    ]


def design_matrix(frame: pd.DataFrame, features: list[str]) -> pd.DataFrame:
    """Inputs as float (booleans become 0/1; missing values stay NaN)."""
    return frame[features].astype(float)


def anchor(target: ModelTarget, frame: pd.DataFrame) -> np.ndarray:
    """Current values of the predicted columns, shape (rows, columns): the persistence forecast."""
    return frame[list(target.columns)].to_numpy(float)


def clip(target: ModelTarget, values: np.ndarray) -> np.ndarray:
    """Clip predictions to the target's physical range."""
    if target.low is None and target.high is None:
        return values
    return np.clip(values, target.low, target.high)


def truth(target: ModelTarget, frame: pd.DataFrame) -> np.ndarray:
    """True 24h-ahead values in scoring units (degrees for wind direction)."""
    if target.kind == "direction":
        sin, cos = (frame[c].to_numpy(float) for c in target.target_columns)
        return angle_deg(sin, cos)
    return frame[target.target_columns[0]].to_numpy(float)


def to_scoring_units(target: ModelTarget, prediction: np.ndarray) -> np.ndarray:
    """Model output (n, len(columns)) -> one value per row in scoring units."""
    if target.kind == "direction":
        return angle_deg(prediction[:, 0], prediction[:, 1])
    return prediction[:, 0]
