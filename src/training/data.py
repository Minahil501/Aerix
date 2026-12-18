"""Load the feature table and split it by time.

Shared by the EDA notebook, the baseline and the Phase 3 training pipeline.
"""

from __future__ import annotations

import math
from pathlib import Path

import pandas as pd

from src.config import CONFIG
from src.ingestion.features import TARGET_NAMES

FEATURES_PATH = Path("artifacts/features.parquet")


def prepare(frame: pd.DataFrame) -> pd.DataFrame:
    """Sort by time, make timestamps UTC and keep one row per hour (the last written)."""
    out = frame.copy()
    out["timestamp"] = pd.to_datetime(out["timestamp"], utc=True)
    out = out.sort_values("timestamp", kind="stable").drop_duplicates("timestamp", keep="last")
    return out.reset_index(drop=True)


def load_features(path: Path = FEATURES_PATH) -> pd.DataFrame:
    """Read the exported feature table (see ``scripts/export_features.py``)."""
    if not path.exists():
        raise FileNotFoundError(
            f"{path} not found. Run `uv run python scripts/export_features.py` first."
        )
    return prepare(pd.read_parquet(path))


def labeled(frame: pd.DataFrame) -> pd.DataFrame:
    """Rows whose 24h-ahead targets are all known (drops the newest 24 hours)."""
    return frame.dropna(subset=list(TARGET_NAMES)).reset_index(drop=True)


def chronological_split(
    frame: pd.DataFrame,
    validation_fraction: float = CONFIG.training.validation_fraction,
    gap_h: int = CONFIG.training.split_gap_h,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Split time-sorted rows: the last ``validation_fraction`` is validation.

    The ``gap_h`` rows just before the validation window are dropped from training, so no
    training target overlaps the validation period (no leakage across the boundary).
    """
    if not 0 < validation_fraction < 1:
        raise ValueError("validation_fraction must be between 0 and 1")
    if not frame["timestamp"].is_monotonic_increasing:
        raise ValueError("frame must be sorted by timestamp")
    n_val = math.ceil(len(frame) * validation_fraction)
    n_train = len(frame) - n_val - gap_h
    if n_train <= 0:
        raise ValueError("not enough rows for a training set")
    train = frame.iloc[:n_train].reset_index(drop=True)
    validation = frame.iloc[len(frame) - n_val :].reset_index(drop=True)
    return train, validation
