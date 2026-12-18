"""Naive 24h baseline: the forecast for t + 24h is the value at t (persistence).

Usage:
    uv run python -m src.training.baseline [--features artifacts/features.parquet]
                                           [--out artifacts/baseline_metrics.json]

Scores are computed on the same chronological validation window the Phase 3 models use, so
"skill vs baseline" compares like with like.
"""

from __future__ import annotations

import argparse
import logging
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
from pydantic import BaseModel

from src.config import CONFIG, POLLUTANT_COLUMNS
from src.ingestion.features import target_name
from src.logging.setup import configure_logging
from src.training.data import FEATURES_PATH, chronological_split, labeled, load_features
from src.training.evaluate import SCORED_TARGETS, TargetScore, angle_deg, score_target

logger = logging.getLogger(__name__)

BASELINE_PATH = Path("artifacts/baseline_metrics.json")
MODEL_NAME = "naive_24h"

# Imputation flags that mark a target column's value as gap-filled.
_IMPUTED_FLAGS: dict[str, tuple[str, ...]] = {
    "aqi": tuple(f"is_imputed_{c}" for c in POLLUTANT_COLUMNS),
    "temperature_c": ("is_imputed_temperature_c",),
    "precipitation_mm": ("is_imputed_precipitation_mm",),
    "rain": ("is_imputed_precipitation_mm",),
    "humidity_pct": ("is_imputed_humidity_pct",),
    "uv_index": ("is_imputed_uv_index",),
    "wind_speed_kmh": ("is_imputed_wind_speed_kmh",),
    "wind_direction_deg": ("is_imputed_wind_direction_deg",),
}


class Window(BaseModel):
    """A time window in UTC."""

    start: datetime
    end: datetime
    rows: int


class BaselineReport(BaseModel):
    """Contents of ``artifacts/baseline_metrics.json``."""

    model: str = MODEL_NAME
    description: str = "Forecast for t + 24h = observed value at t (persistence)."
    generated_at: datetime
    horizon_h: int
    split_gap_h: int
    train: Window
    validation: Window
    scores: list[TargetScore]


def add_target_imputed(frame: pd.DataFrame) -> pd.DataFrame:
    """Add ``target_imputed_<column>``: was the value 24h later gap-filled?

    Joined on timestamp + horizon, so it does not assume the rows are gap-free.
    """
    horizon = pd.Timedelta(hours=CONFIG.features.horizon_h)
    flags = frame.set_index("timestamp")
    later = frame["timestamp"] + horizon
    out = frame.copy()
    for target, columns in _IMPUTED_FLAGS.items():
        present = [c for c in columns if c in flags.columns]
        if not present:
            continue
        any_imputed = flags[present].eq(True).any(axis=1)
        out[f"target_imputed_{target}"] = any_imputed.reindex(later, fill_value=False).to_numpy()
    return out


def truth_and_prediction(frame: pd.DataFrame, target: str) -> tuple[np.ndarray, np.ndarray]:
    """True 24h-ahead values and the persistence forecast for one scored target."""
    if target == "wind_direction_deg":
        truth = angle_deg(frame[target_name("wind_dir_sin")], frame[target_name("wind_dir_cos")])
        pred = angle_deg(frame["wind_dir_sin"], frame["wind_dir_cos"])
        return truth, pred
    return frame[target_name(target)].to_numpy(float), frame[target].to_numpy(float)


def score_baseline(validation: pd.DataFrame) -> list[TargetScore]:
    """Persistence scores for every scored target on ``validation``."""
    scores = []
    for target in SCORED_TARGETS:
        truth, pred = truth_and_prediction(validation, target)
        flag = f"target_imputed_{target}"
        imputed = validation[flag].to_numpy(bool) if flag in validation else None
        scores.append(score_target(target, truth, pred, imputed))
    return scores


def _window(frame: pd.DataFrame) -> Window:
    return Window(start=frame["timestamp"].min(), end=frame["timestamp"].max(), rows=len(frame))


def build_report(features: pd.DataFrame) -> BaselineReport:
    """Split ``features`` by time and score the baseline on the validation window."""
    rows = labeled(add_target_imputed(features))
    train, validation = chronological_split(rows)
    return BaselineReport(
        generated_at=datetime.now(UTC),
        horizon_h=CONFIG.features.horizon_h,
        split_gap_h=CONFIG.training.split_gap_h,
        train=_window(train),
        validation=_window(validation),
        scores=score_baseline(validation),
    )


def main(argv: list[str] | None = None) -> int:
    """Compute the baseline and write it as JSON."""
    parser = argparse.ArgumentParser(description="Naive 24h baseline scores.")
    parser.add_argument("--features", type=Path, default=FEATURES_PATH)
    parser.add_argument("--out", type=Path, default=BASELINE_PATH)
    args = parser.parse_args(argv)

    configure_logging("baseline")
    report = build_report(load_features(args.features))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(report.model_dump_json(indent=2) + "\n", encoding="utf-8")
    for s in report.scores:
        logger.info("%s: RMSE %.3f MAE %.3f R2 %s (n=%s)", s.target, s.rmse, s.mae, s.r2, s.n)
    logger.info("Wrote %s", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
