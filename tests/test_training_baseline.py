"""Tests for the time split, scoring functions and the naive 24h baseline."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from src.config import CONFIG
from src.ingestion.features import TARGET_NAMES, target_name
from src.training.baseline import (
    BaselineReport,
    add_target_imputed,
    build_report,
    truth_and_prediction,
)
from src.training.data import chronological_split, labeled, prepare
from src.training.evaluate import (
    SCORED_TARGETS,
    angle_deg,
    angular_error_deg,
    angular_scores,
    regression_scores,
    score_target,
)

HORIZON = CONFIG.features.horizon_h


def _hours(n: int) -> pd.DatetimeIndex:
    return pd.date_range("2025-01-01", periods=n, freq="h", tz="UTC")


def _frame(n: int = 200) -> pd.DataFrame:
    """A small feature-like table: base columns plus their exact 24h-ahead targets."""
    rng = np.random.default_rng(0)
    ts = _hours(n)
    hour = ts.hour.to_numpy()
    direction = rng.uniform(0, 360, n)
    base = {
        "aqi": 150 + 30 * np.sin(2 * np.pi * hour / 24) + rng.normal(0, 5, n),
        "temperature_c": 20 + 5 * np.sin(2 * np.pi * hour / 24),
        "precipitation_mm": rng.choice([0.0, 0.0, 0.0, 1.2], n),
        "humidity_pct": rng.uniform(30, 90, n),
        "uv_index": np.clip(5 * np.sin(2 * np.pi * (hour - 6) / 24), 0, None),
        "wind_speed_kmh": rng.uniform(0, 15, n),
        "wind_dir_sin": np.sin(np.deg2rad(direction)),
        "wind_dir_cos": np.cos(np.deg2rad(direction)),
    }
    frame = pd.DataFrame({"timestamp": ts, **base})
    frame["rain"] = (frame["precipitation_mm"] >= 0.1).astype(float)
    for column in ("is_imputed_pm2_5", "is_imputed_pm10", "is_imputed_no2", "is_imputed_o3"):
        frame[column] = False
    for column in (*base, "rain"):
        frame[target_name(column)] = frame[column].shift(-HORIZON)
    return frame


# --- data.py ---------------------------------------------------------------------------


def test_prepare_sorts_dedupes_and_sets_utc() -> None:
    ts = _hours(3)
    raw = pd.DataFrame({"timestamp": [ts[2], ts[0], ts[1], ts[1]], "v": [3, 1, 2, 22]})
    out = prepare(raw)
    # Sorted by time; for the duplicated hour the row written last (22) wins.
    assert list(out["v"]) == [1, 22, 3]
    assert str(out["timestamp"].dt.tz) == "UTC"


def test_labeled_drops_exactly_rows_with_null_targets() -> None:
    frame = _frame(100)
    assert set(TARGET_NAMES) <= set(frame.columns)
    out = labeled(frame)
    assert len(out) == 100 - HORIZON
    assert out["timestamp"].max() == frame["timestamp"].iloc[-HORIZON - 1]


def test_split_is_chronological_with_gap_and_no_target_leakage() -> None:
    frame = labeled(_frame(400))
    train, validation = chronological_split(frame, validation_fraction=0.15, gap_h=HORIZON)
    assert len(validation) == math.ceil(len(frame) * 0.15)
    assert len(train) + HORIZON + len(validation) == len(frame)
    # The latest training target time is before the first validation input.
    last_train_target_time = train["timestamp"].max() + pd.Timedelta(hours=HORIZON)
    assert last_train_target_time < validation["timestamp"].min()


@pytest.mark.parametrize("fraction", [0, 1, -0.1, 1.5])
def test_split_rejects_bad_fraction(fraction: float) -> None:
    with pytest.raises(ValueError):
        chronological_split(_frame(100), validation_fraction=fraction)


def test_split_rejects_unsorted_rows() -> None:
    with pytest.raises(ValueError):
        chronological_split(_frame(100).iloc[::-1])


# --- evaluate.py -----------------------------------------------------------------------


def test_regression_scores_known_values() -> None:
    scores = regression_scores([1, 2, 3, 4], [2, 2, 3, 6])
    assert scores["n"] == 4
    assert scores["mae"] == pytest.approx(0.75)
    assert scores["rmse"] == pytest.approx(math.sqrt(5 / 4))
    # SST = 5, SSE = 5 -> R² = 0
    assert scores["r2"] == pytest.approx(0.0)


def test_regression_scores_perfect_and_ignores_nan() -> None:
    scores = regression_scores([1, 2, np.nan, 4], [1, 2, 3, 4])
    assert scores["n"] == 3
    assert scores["rmse"] == 0 and scores["r2"] == pytest.approx(1.0)


def test_regression_scores_r2_none_for_constant_truth() -> None:
    assert regression_scores([0, 0, 0], [0, 1, 0])["r2"] is None


def test_regression_scores_rejects_shape_mismatch_and_empty() -> None:
    with pytest.raises(ValueError):
        regression_scores([1, 2], [1])
    with pytest.raises(ValueError):
        regression_scores([np.nan], [1])


def test_angle_deg_from_sin_cos() -> None:
    angles = np.array([0, 90, 180, 270, 359])
    rad = np.deg2rad(angles)
    np.testing.assert_allclose(angle_deg(np.sin(rad), np.cos(rad)), angles, atol=1e-9)


def test_angular_error_wraps_around_north() -> None:
    np.testing.assert_allclose(angular_error_deg([359, 10, 90], [1, 350, 270]), [2, 20, 180])


def test_angular_scores() -> None:
    scores = angular_scores([359, 0], [1, 90])
    assert scores["mae"] == pytest.approx(46)
    assert scores["r2"] is None


def test_score_target_metadata_and_imputed_share() -> None:
    score = score_target("aqi", [1, 2, 3, 4], [1, 2, 3, 4], imputed=[True, False, False, False])
    assert (score.metric, score.unit, score.n) == ("aqi", "US AQI", 4)
    assert score.imputed_share == pytest.approx(0.25)


# --- baseline.py -----------------------------------------------------------------------


def test_persistence_prediction_is_value_24h_earlier() -> None:
    frame = labeled(_frame(100))
    truth, pred = truth_and_prediction(frame, "aqi")
    # The target at row t is the value at row t + 24, and the forecast is the value at t.
    np.testing.assert_allclose(truth[:-HORIZON], frame["aqi"].to_numpy()[HORIZON:])
    np.testing.assert_allclose(pred, frame["aqi"].to_numpy())


def test_wind_direction_baseline_uses_degrees() -> None:
    frame = labeled(_frame(100))
    truth, pred = truth_and_prediction(frame, "wind_direction_deg")
    assert truth.min() >= 0 and truth.max() < 360
    np.testing.assert_allclose(pred, angle_deg(frame["wind_dir_sin"], frame["wind_dir_cos"]))


def test_add_target_imputed_looks_24h_ahead() -> None:
    frame = _frame(60)
    frame.loc[30, "is_imputed_pm10"] = True
    out = add_target_imputed(frame)
    flagged = out.index[out["target_imputed_aqi"]].tolist()
    assert flagged == [30 - HORIZON]


def test_perfectly_periodic_series_scores_perfectly() -> None:
    # Temperature repeats exactly every 24h in the fixture, so persistence is exact.
    report = build_report(_frame(400))
    temperature = next(s for s in report.scores if s.target == "temperature_c")
    assert temperature.rmse == pytest.approx(0, abs=1e-9)


def test_report_covers_every_target_and_round_trips() -> None:
    report = build_report(_frame(400))
    assert [s.target for s in report.scores] == list(SCORED_TARGETS)
    assert report.validation.start > report.train.end
    again = BaselineReport.model_validate_json(report.model_dump_json())
    assert again == report
