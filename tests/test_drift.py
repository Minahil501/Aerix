"""Drift Agent: PSI data drift, MAE-ratio model drift, cooldown, too little data, GitHub actions."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from src.agents.drift import (
    DriftContext,
    bin_shares,
    data_drift,
    model_drift,
    psi,
    run_drift,
    seasonal_windows,
)
from src.agents.forecast import LoadedModel
from src.config import CONFIG
from src.training.psi import training_bins

NOW = datetime(2026, 12, 21, 12, tzinfo=UTC)
TRAIN_END = NOW - timedelta(days=60)
AQI_SD = 30.0


def _history(days: int = 500, seed: int = 0) -> pd.DataFrame:
    """Hourly features: AQI without a season, temperature with a strong yearly cycle."""
    rng = np.random.default_rng(seed)
    ts = pd.date_range(NOW - timedelta(days=days), NOW, freq="h", inclusive="left")
    n = len(ts)
    season = np.cos(2 * np.pi * (ts.dayofyear.to_numpy() - 200) / 365.25)
    precipitation = np.where(rng.random(n) < 0.1, rng.exponential(2, n), 0.0)
    return pd.DataFrame(
        {
            "timestamp": ts,
            "aqi": rng.normal(200, AQI_SD, n),
            "temperature_c": 25 + 10 * season + rng.normal(0, 2, n),
            "precipitation_mm": precipitation,
            "rain": (precipitation >= 0.1).astype(float),
            "wind_direction_deg": rng.uniform(0, 360, n),
        }
    )


def _model(frame: pd.DataFrame, validation_mae: float = 1.0, version: int = 1) -> LoadedModel:
    """A production model as the Drift Agent sees it: version, metadata and PSI bins."""
    train = frame[frame["timestamp"] <= TRAIN_END]
    meta = {
        "train_start": train["timestamp"].min().isoformat(),
        "train_end": TRAIN_END.isoformat(),
        "score": {"mae": validation_mae},
    }
    bins = training_bins(train, ("aqi", "temperature_c", "precipitation_mm"))
    return LoadedModel(None, None, version, meta, bins)  # forecaster unused by drift


class FakeNotifier:
    def __init__(self, fail_dispatch: bool = False) -> None:
        self.fail_dispatch = fail_dispatch
        self.dispatched: list[str] = []
        self.issues: list[tuple[str, str]] = []

    def dispatch(self, reason: str) -> None:
        if self.fail_dispatch:
            raise RuntimeError("HTTP 403")
        self.dispatched.append(reason)

    def open_issue(self, title: str, body: str) -> int:
        self.issues.append((title, body))
        return len(self.issues)


def _ctx(frame, ledger=None, notifier=None, last_retrain=None) -> DriftContext:
    def load_features(start, end):
        ts = frame["timestamp"]
        return frame[(ts >= pd.Timestamp(start)) & (ts < pd.Timestamp(end))]

    return DriftContext(
        run_id="drift-test",
        now=NOW,
        load_features=load_features,
        load_ledger=lambda since: pd.DataFrame() if ledger is None else ledger,
        last_retrain=lambda: last_retrain,
        notifier=notifier,
    )


def _shift_last_week(frame: pd.DataFrame, column: str, by: float) -> pd.DataFrame:
    shifted = frame.copy()
    recent = shifted["timestamp"] >= NOW - timedelta(days=CONFIG.drift.window_days)
    shifted.loc[recent, column] += by
    return shifted


# --- PSI -------------------------------------------------------------------------------------


def test_psi_is_zero_for_the_same_data_and_bins_are_right_closed() -> None:
    values = np.random.default_rng(1).normal(0, 1, 2000)
    edges = training_bins(pd.DataFrame({"x": values}), ("x",))["x"]
    assert psi(values, values, edges) == pytest.approx(0.0)
    # A value equal to an edge falls in the lower bin, so dry hours (0 mm) form their own bin.
    assert bin_shares([0.0, 0.0, 0.0, 1.5], [0.0]).tolist() == [0.75, 0.25]


def test_seasonal_windows_wrap_the_new_year_and_stay_inside_training() -> None:
    start, end = pd.Timestamp("2026-12-25", tz="UTC"), pd.Timestamp("2027-01-01", tz="UTC")
    train = (pd.Timestamp("2025-03-01", tz="UTC"), pd.Timestamp("2026-08-28", tz="UTC"))
    windows = seasonal_windows(start, end, *train, margin_days=15)
    # 2025-12-10 .. 2026-01-16 is in training; the same weeks of 2024 are before training.
    assert windows == [(pd.Timestamp("2025-12-10", tz="UTC"), pd.Timestamp("2026-01-16", tz="UTC"))]


def test_injected_data_drift_is_logged_and_triggers_retraining() -> None:
    """Acceptance: a feature shifted by 2 sigma -> PSI > 0.2, drift_log row, retrain dispatched."""
    frame = _shift_last_week(_history(), "aqi", 2 * AQI_SD)
    notifier = FakeNotifier()
    ctx = _ctx(frame, notifier=notifier)
    result = run_drift(ctx, {"aqi": _model(frame)})

    assert result.scores["psi_aqi"] > CONFIG.drift.psi_threshold
    assert result.scores["psi_temperature_c"] < CONFIG.drift.psi_threshold
    assert [e.metric_or_feature for e in ctx.events] == ["aqi"]
    event = ctx.events[0]
    assert event.drift_type == "data" and event.action_taken == "retrain_triggered"
    assert event.run_id == "drift-test" and event.threshold == CONFIG.drift.psi_threshold
    assert notifier.dispatched == ["drift"]
    title, body = notifier.issues[0]
    assert "aqi" in title and "reason=drift" in body
    assert not result.errors


def test_same_season_reference_ignores_the_normal_yearly_cycle() -> None:
    """Temperature follows its season: no drift against the same weeks, a lot against the year."""
    frame = _history()
    recent = frame[frame["timestamp"] >= NOW - timedelta(days=7)]
    train = frame[frame["timestamp"] <= TRAIN_END]
    bins = training_bins(train, ("temperature_c",))
    windows = seasonal_windows(
        pd.Timestamp(NOW - timedelta(days=7)),
        pd.Timestamp(NOW),
        train["timestamp"].min(),
        pd.Timestamp(TRAIN_END),
    )
    season = pd.concat(
        [train[(train["timestamp"] >= a) & (train["timestamp"] < b)] for a, b in windows]
    )
    same_season = data_drift(recent, season, bins)[0].score
    whole_year = data_drift(recent, train, bins)[0].score
    assert same_season < CONFIG.drift.psi_threshold < whole_year


# --- model drift -----------------------------------------------------------------------------


def _ledger(
    frame: pd.DataFrame,
    metric: str,
    column: str,
    error: float,
    scale: float = 1.0,
    hours: int = 24 * 6,
    version: int = 1,
) -> pd.DataFrame:
    """Matured forecasts: actual ± ``error`` (MAE = error), plus an older, perfect re-issue."""
    actual = frame.set_index("timestamp")[column]
    times = pd.date_range(NOW - timedelta(hours=hours), NOW - timedelta(hours=1), freq="h")
    signs = np.where(np.arange(len(times)) % 2 == 0, 1.0, -1.0)
    newest = pd.DataFrame(
        {
            "metric": metric,
            "target_time": times,
            "issued_at": times - timedelta(hours=1),
            "value": (actual.reindex(times).to_numpy() + error * signs) * scale,
            "model_version": version,
        }
    )
    older = newest.assign(
        issued_at=times - timedelta(hours=20), value=actual.reindex(times).to_numpy() * scale
    )
    return pd.concat([older, newest], ignore_index=True)


def test_injected_model_drift_at_twice_the_validation_error_is_logged() -> None:
    """Acceptance: forecasts at 2x validation MAE -> ratio > 1.5 -> drift_log row."""
    frame = _history()
    ledger = _ledger(frame, "aqi", "aqi", error=20.0)
    models = {"aqi": _model(frame, validation_mae=10.0)}
    checks = model_drift(ledger, frame, models, NOW - timedelta(days=7))
    aqi = next(c for c in checks if c.name == "aqi")
    # The newest issue of each hour counts (the perfect older re-issue is ignored).
    assert aqi.score == pytest.approx(2.0) and aqi.n == 24 * 6 and aqi.drifted

    notifier = FakeNotifier()
    ctx = _ctx(frame, ledger, notifier)
    run_drift(ctx, models)
    model_events = [e for e in ctx.events if e.drift_type == "model"]
    assert [(e.metric_or_feature, e.score) for e in model_events] == [("aqi", 2.0)]
    assert model_events[0].threshold == CONFIG.drift.mae_ratio_threshold


def test_model_drift_scores_rain_chance_as_probability_and_direction_by_angle() -> None:
    frame = _history()
    ledger = pd.concat(
        [
            _ledger(frame, "rain_probability_pct", "rain", error=0.0, scale=100.0),
            _ledger(frame, "wind_direction_deg", "wind_direction_deg", error=0.0),
        ]
    )
    # A 359° forecast for a 1° wind is 2° off, not 358°.
    ledger.loc[ledger["metric"] == "wind_direction_deg", "value"] += 360.0
    models = {"rain": _model(frame, 0.2), "wind_direction_deg": _model(frame, 40.0)}
    checks = {c.name: c for c in model_drift(ledger, frame, models, NOW - timedelta(days=7))}
    assert checks["rain"].score == pytest.approx(0.0)
    assert checks["wind_direction_deg"].score == pytest.approx(0.0)


def test_forecasts_of_an_older_model_version_do_not_count() -> None:
    frame = _history()
    ledger = _ledger(frame, "aqi", "aqi", error=30.0, version=1)
    checks = model_drift(
        ledger, frame, {"aqi": _model(frame, 10.0, version=2)}, NOW - timedelta(days=7)
    )
    aqi = next(c for c in checks if c.name == "aqi")
    assert aqi.score is None and aqi.n == 0


# --- cooldown, too little data, GitHub failures ------------------------------------------------


def test_second_trigger_within_24h_is_only_logged() -> None:
    """Acceptance: a second drift within the cooldown -> action_taken=logged, no dispatch."""
    frame = _shift_last_week(_history(), "aqi", 2 * AQI_SD)
    notifier = FakeNotifier()
    ctx = _ctx(frame, notifier=notifier, last_retrain=NOW - timedelta(hours=3))
    result = run_drift(ctx, {"aqi": _model(frame)})
    assert [e.action_taken for e in ctx.events] == ["logged"]
    assert notifier.dispatched == [] and notifier.issues == []
    assert any("cooldown" in a for a in result.actions)

    # After the cooldown, drift triggers retraining again.
    ctx = _ctx(frame, notifier=notifier, last_retrain=NOW - timedelta(hours=25))
    run_drift(ctx, {"aqi": _model(frame)})
    assert ctx.events[0].action_taken == "retrain_triggered"


def test_too_little_data_skips_cleanly() -> None:
    """Acceptance: under 48 samples -> checks skipped with a note, no events, no errors."""
    frame = _history()
    recent_only = frame[frame["timestamp"] >= NOW - timedelta(hours=30)]  # 30 hours of data
    ledger = _ledger(frame, "aqi", "aqi", error=50.0, hours=20)  # 20 matured forecasts
    notifier = FakeNotifier()
    ctx = _ctx(recent_only, ledger, notifier)
    result = run_drift(ctx, {"aqi": _model(frame, 10.0)})
    assert ctx.events == [] and notifier.dispatched == [] and not result.errors
    assert result.scores == {}
    assert any("skipped" in a and "too little data" in a for a in result.actions)


def test_no_models_or_ledger_yet_is_not_an_error() -> None:
    ctx = _ctx(_history())
    result = run_drift(ctx, {})
    assert ctx.events == [] and not result.errors
    assert any("no model with saved PSI bins" in a for a in result.actions)


def test_without_a_token_drift_is_logged_only() -> None:
    frame = _shift_last_week(_history(), "aqi", 2 * AQI_SD)
    ctx = _ctx(frame, notifier=None)
    result = run_drift(ctx, {"aqi": _model(frame)})
    assert [e.action_taken for e in ctx.events] == ["logged"]
    assert any("GH_DISPATCH_TOKEN" in a for a in result.actions)


def test_failed_dispatch_still_notifies_and_records_the_error() -> None:
    frame = _shift_last_week(_history(), "aqi", 2 * AQI_SD)
    notifier = FakeNotifier(fail_dispatch=True)
    ctx = _ctx(frame, notifier=notifier)
    result = run_drift(ctx, {"aqi": _model(frame)})
    assert [e.action_taken for e in ctx.events] == ["notified"]
    assert "could not be started" in notifier.issues[0][1]
    assert any("dispatch failed" in e for e in result.errors)


def test_drift_events_are_written_to_drift_log() -> None:
    from src.agents.state import AgentState
    from src.logging.writers import write_run
    from tests.test_agents import FakeFeatureStore

    frame = _shift_last_week(_history(), "aqi", 2 * AQI_SD)
    ctx = _ctx(frame, notifier=FakeNotifier())
    run_drift(ctx, {"aqi": _model(frame)})
    fs = FakeFeatureStore()
    write_run(fs, AgentState(run_id="drift-test", issued_at=NOW), [], ctx.events)
    rows = fs.groups[CONFIG.feature_store.drift_log_group].inserts[0]
    assert rows[["metric_or_feature", "drift_type", "action_taken"]].values.tolist() == [
        ["aqi", "data", "retrain_triggered"]
    ]
    assert str(rows["detected_at"].dtype) == "datetime64[ns, UTC]"
