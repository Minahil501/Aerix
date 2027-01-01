"""Tests for the Phase 3 model families, intervals, explanations, registry rules and pipeline."""

from __future__ import annotations

import shutil
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from src.config import BASE_COLUMNS, CONFIG
from src.ingestion.features import build_features
from src.training import run as run_module
from src.training.baseline import add_target_imputed
from src.training.explain import _shap_by_output, explain, explain_tabular
from src.training.intervals import IntervalModel, band, coverage
from src.training.models import Forecaster, train_family
from src.training.psi import bin_edges, training_bins
from src.training.registry import (
    BundleMetadata,
    ModelRegistry,
    load_bundle,
    registry_metrics,
    should_promote,
    skill,
    write_bundle,
)
from src.training.sarimax import _model, forecast_every_origin, fourier_terms
from src.training.targets import (
    MODEL_TARGETS,
    TARGETS_BY_NAME,
    design_matrix,
    feature_columns,
    to_scoring_units,
)

HOURS = 24 * 40


@pytest.fixture(autouse=True)
def small_models(monkeypatch: pytest.MonkeyPatch) -> None:
    """Shrink the models so the suite stays fast; the logic under test is unchanged."""
    cfg = CONFIG.training
    for name, value in {
        "rf_n_estimators": 10,
        "lgbm_n_estimators": 30,
        "lstm_epochs": 2,
        "lstm_hidden_size": 8,
        "shap_sample_rows": 60,
    }.items():
        monkeypatch.setattr(cfg, name, value)


def _hourly(hours: int = HOURS, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2025-01-01", periods=hours, freq="h", tz="UTC", name="timestamp")
    hour = idx.hour.to_numpy()
    day = 2 * np.pi * hour / 24
    df = pd.DataFrame(index=idx)
    df["temperature_c"] = 20 + 6 * np.sin(day) + rng.normal(0, 1, hours)
    df["humidity_pct"] = np.clip(60 - 15 * np.sin(day) + rng.normal(0, 5, hours), 5, 100)
    df["precipitation_mm"] = np.where(rng.random(hours) < 0.08, rng.exponential(2, hours), 0.0)
    df["wind_speed_kmh"] = np.abs(5 + 2 * np.sin(day) + rng.normal(0, 1.5, hours))
    df["wind_direction_deg"] = (180 + 60 * np.sin(day) + rng.normal(0, 30, hours)) % 360
    df["uv_index"] = np.clip(8 * np.sin(2 * np.pi * (hour - 6) / 24), 0, None)
    for column, level in (("pm2_5", 80), ("pm10", 120), ("no2", 20), ("o3", 60)):
        df[column] = level + 20 * np.cos(day) + rng.normal(0, 5, hours)
    df["aqi"] = 100 + 40 * np.cos(day) + rng.normal(0, 8, hours)
    for column in BASE_COLUMNS:
        df[f"is_imputed_{column}"] = False
    return df


@pytest.fixture(scope="module")
def frame() -> pd.DataFrame:
    return add_target_imputed(build_features(_hourly()))


def _rows(frame: pd.DataFrame) -> tuple[pd.Index, pd.Index]:
    return run_module.split_rows(frame)


# --- targets and features --------------------------------------------------------------------


def test_feature_columns_exclude_labels_and_live_only_extras(frame: pd.DataFrame) -> None:
    frame = frame.assign(aqicn_aqi=np.nan, ow_temperature_c=np.nan)
    features = feature_columns(frame)
    assert not [c for c in features if c.startswith("target_")]
    assert {"timestamp", "city", "wind_direction_deg", "aqicn_aqi", "ow_temperature_c"}.isdisjoint(
        features
    )
    assert {"aqi", "aqi_lag_24h", "hour_sin", "is_imputed_pm2_5"} <= set(features)


def test_split_rows_are_chronological_with_a_gap(frame: pd.DataFrame) -> None:
    train, validation = _rows(frame)
    assert train.intersection(validation).empty
    last_train = frame.loc[train, "timestamp"].max()
    first_validation = frame.loc[validation, "timestamp"].min()
    gap = (first_validation - last_train) / pd.Timedelta(hours=1)
    assert gap > CONFIG.training.split_gap_h


# --- families -------------------------------------------------------------------------------


@pytest.mark.parametrize("family", ["ridge", "random_forest", "lightgbm"])
def test_tabular_families_predict_every_row_in_range(frame: pd.DataFrame, family: str) -> None:
    train, _ = _rows(frame)
    fitted = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)
    assert set(fitted) == set(TARGETS_BY_NAME)
    for name, forecaster in fitted.items():
        target = TARGETS_BY_NAME[name]
        prediction = forecaster.predict(frame)
        assert prediction.shape == (len(frame), len(target.columns))
        assert np.isfinite(prediction).all()
        if target.low is not None:
            assert prediction.min() >= target.low
        if target.high is not None:
            assert prediction.max() <= target.high


def test_save_and_load_give_identical_predictions(frame: pd.DataFrame, tmp_path: Path) -> None:
    train, _ = _rows(frame)
    forecaster = train_family("lightgbm", frame, train, feature_columns(frame), MODEL_TARGETS)[
        "aqi"
    ]
    forecaster.save(tmp_path)
    np.testing.assert_allclose(Forecaster.load(tmp_path).predict(frame), forecaster.predict(frame))


@pytest.mark.parametrize("family", ["lightgbm", "sarimax", "lstm"])
def test_predictions_do_not_use_future_rows(frame: pd.DataFrame, family: str) -> None:
    """Changing everything after hour t must not change the forecast made at t."""
    train, _ = _rows(frame)
    forecaster = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    t = len(frame) - 100
    changed = frame.copy()
    numeric = changed.select_dtypes("number").columns
    changed.loc[t + 1 :, numeric] = changed.loc[t + 1 :, numeric] * 3 + 7
    before, after = forecaster.predict(frame), forecaster.predict(changed)
    np.testing.assert_allclose(before[: t + 1], after[: t + 1], rtol=1e-6, atol=1e-6)


def test_sarimax_every_origin_matches_statsmodels_forecast(frame: pd.DataFrame) -> None:
    y = frame["temperature_c"].to_numpy(float)
    ts = frame["timestamp"]
    params = _model(y[:600], fourier_terms(ts[:600])).fit(disp=False, maxiter=100).params
    every = forecast_every_origin(y, ts, params, 24)
    for origin in (650, 700):
        history = _model(y[: origin + 1], fourier_terms(ts[: origin + 1])).filter(params)
        future = pd.DatetimeIndex(ts[origin + 1 : origin + 25])
        expected = history.forecast(steps=24, exog=fourier_terms(future))[-1]
        assert every[origin] == pytest.approx(float(expected), rel=1e-8)


def test_sarimax_skips_the_rain_classifier(frame: pd.DataFrame) -> None:
    train, _ = _rows(frame)
    fitted = train_family("sarimax", frame, train, feature_columns(frame), MODEL_TARGETS)
    assert "rain" not in fitted and "wind_direction_deg" in fitted


def test_lstm_shares_one_network_and_warms_up(frame: pd.DataFrame, tmp_path: Path) -> None:
    train, _ = _rows(frame)
    fitted = train_family("lstm", frame, train, feature_columns(frame), MODEL_TARGETS)
    networks = {id(f.network) for f in fitted.values()}  # type: ignore[attr-defined]
    assert len(networks) == 1 and set(fitted) == set(TARGETS_BY_NAME)
    prediction = fitted["temperature_c"].predict(frame)
    window = CONFIG.training.lstm_window_h
    assert np.isnan(prediction[: window - 1]).all() and np.isfinite(prediction[window:]).all()
    fitted["temperature_c"].save(tmp_path)
    np.testing.assert_allclose(Forecaster.load(tmp_path).predict(frame), prediction)


@pytest.mark.parametrize("family", ["random_forest", "lightgbm", "lstm"])
def test_same_data_gives_the_same_model(frame: pd.DataFrame, family: str) -> None:
    """A rerun must not beat the champion by luck: training is fully seeded."""
    import torch

    train, _ = _rows(frame)
    first = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    torch.rand(1000)  # move the global RNG, as other code running before training would
    np.random.default_rng().random(1000)
    second = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    np.testing.assert_allclose(first.predict(frame), second.predict(frame), rtol=1e-9, atol=1e-9)


def test_wind_direction_is_scored_in_degrees(frame: pd.DataFrame) -> None:
    train, _ = _rows(frame)
    forecaster = train_family("ridge", frame, train, feature_columns(frame), MODEL_TARGETS)[
        "wind_direction_deg"
    ]
    degrees = to_scoring_units(forecaster.target, forecaster.predict(frame))
    assert degrees.min() >= 0 and degrees.max() < 360


# --- intervals ------------------------------------------------------------------------------


def test_interval_band_is_ordered_and_calibrated(frame: pd.DataFrame) -> None:
    train, validation = _rows(frame)
    model = IntervalModel(TARGETS_BY_NAME["temperature_c"], feature_columns(frame)).fit(
        frame, train
    )
    lower, upper = model.predict(frame.loc[validation])
    assert (lower <= upper).all() and np.isfinite(model.margin)
    stats = coverage(frame.loc[validation, "target_temperature_c_24h"].to_numpy(), lower, upper)
    assert 0.5 <= stats["coverage"] <= 1.0


def test_intervals_reject_non_regression_targets() -> None:
    with pytest.raises(ValueError):
        IntervalModel(TARGETS_BY_NAME["rain"], ["aqi"])


def test_interval_edges_near_zero_snap_to_the_floor(monkeypatch: pytest.MonkeyPatch) -> None:
    """Quantile noise like 1e-7 mm must not push dry hours (truth 0) outside the band."""
    model = IntervalModel(TARGETS_BY_NAME["precipitation_mm"], ["aqi"])
    raw = (np.array([6e-7, 0.004, 0.3]), np.array([0.002, 0.8, 1.2]))
    monkeypatch.setattr(model, "_raw", lambda frame: raw)
    lower, upper = model.predict(pd.DataFrame())
    assert list(lower) == [0.0, 0.0, 0.3] and list(upper) == [0.0, 0.8, 1.2]
    assert coverage(np.zeros(3), lower, upper)["coverage"] == pytest.approx(2 / 3)


def test_band_contains_point_and_coverage_counts() -> None:
    lower, upper = band(np.array([5.0, 1.0]), np.array([2.0, 2.0]), np.array([4.0, 4.0]))
    assert list(lower) == [2.0, 1.0] and list(upper) == [5.0, 4.0]
    stats = coverage(np.array([1.0, 3.0, 9.0]), np.zeros(3), np.full(3, 4.0))
    assert stats["coverage"] == pytest.approx(2 / 3) and stats["mean_width"] == 4.0


# --- explanations ---------------------------------------------------------------------------


@pytest.mark.parametrize("family", ["ridge", "lightgbm", "random_forest"])
def test_shap_values_add_up_to_the_prediction(frame: pd.DataFrame, family: str) -> None:
    """Additivity: base value + the row's SHAP values = the model's prediction."""
    train, validation = _rows(frame)
    forecaster = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)[
        "temperature_c"
    ]
    latest = frame.index[-24:]
    x = design_matrix(frame.loc[latest], forecaster.features)
    background = design_matrix(frame.loc[validation[:60]], forecaster.features)
    [(_, matrix, base)] = _shap_by_output(forecaster, x, background)
    np.testing.assert_allclose(
        base + matrix.sum(axis=1),
        forecaster._predict(frame.loc[latest])[:, 0],
        rtol=1e-4,
        atol=1e-4,
    )
    result = explain_tabular(forecaster, frame, validation[:60], latest)
    assert len(result.global_importance) <= CONFIG.training.shap_top_features
    assert len(result.latest) == 24
    assert result.latest[0].issued_for == frame.loc[latest[0], "timestamp"].isoformat()


def test_shap_covers_both_wind_direction_outputs(frame: pd.DataFrame) -> None:
    train, validation = _rows(frame)
    for family in ("lightgbm", "random_forest"):
        forecaster = train_family(family, frame, train, feature_columns(frame), MODEL_TARGETS)[
            "wind_direction_deg"
        ]
        result = explain_tabular(forecaster, frame, validation[:40], frame.index[-24:])
        assert {e.output for e in result.latest} == set(forecaster.target.target_columns)


def test_linear_shap_is_exact(frame: pd.DataFrame) -> None:
    train, validation = _rows(frame)
    forecaster = train_family("ridge", frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    x = design_matrix(frame.loc[validation[:30]], forecaster.features)
    [(_, matrix, base)] = _shap_by_output(forecaster, x, x)
    np.testing.assert_allclose(
        base + matrix.sum(axis=1), forecaster._predict(frame.loc[validation[:30]])[:, 0]
    )


def test_lstm_gets_permutation_importance_and_sarimax_none(frame: pd.DataFrame) -> None:
    train, validation = _rows(frame)
    lstm = train_family("lstm", frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    sarimax = train_family("sarimax", frame, train, feature_columns(frame), MODEL_TARGETS)["aqi"]
    assert explain(lstm, frame, validation, frame.index[-24:]).method == "permutation"
    assert explain(sarimax, frame, validation, frame.index[-24:]).method == "none"


# --- PSI bins and registry rules ------------------------------------------------------------


def test_psi_bin_edges() -> None:
    edges = bin_edges(np.arange(1001, dtype=float))
    assert len(edges) == 9 and edges[0] == pytest.approx(100) and edges[-1] == pytest.approx(900)
    assert bin_edges(np.zeros(50)) == [0.0]
    assert bin_edges(np.array([np.nan])) == []


def test_training_bins_only_for_present_columns(frame: pd.DataFrame) -> None:
    bins = training_bins(frame, ("aqi", "not_a_column"))
    assert list(bins) == ["aqi"]


@pytest.mark.parametrize(
    ("challenger", "champion", "expected"),
    [
        (1.0, None, True),
        (1.0, float("nan"), True),
        (0.9, 1.0, True),
        (1.0, 1.0, False),
        (0.9995, 1.0, False),
        (1.1, 1.0, False),
    ],
)
def test_should_promote(challenger: float, champion: float | None, expected: bool) -> None:
    assert should_promote(challenger, champion) is expected


def test_skill_vs_baseline() -> None:
    assert skill(0.8, 1.0) == pytest.approx(0.2)
    assert skill(1.0, 0.0) is None


# --- registry and pipeline with a fake Hopsworks --------------------------------------------


class _FakeModel:
    def __init__(
        self,
        name: str,
        version: int,
        directory: Path | None = None,
        registry: _FakeRegistry | None = None,
    ) -> None:
        self.name, self.version, self.directory = name, version, directory
        self.registry = registry

    def save(self, path: str) -> None:
        if self.registry is not None and self.registry.fail_upload:
            raise ConnectionError("Remote end closed connection without response")
        self.directory = Path(path)

    def download(self, local_path: str | None = None) -> str:
        if self.directory is None:  # a version whose upload never finished
            raise RuntimeError("Metadata operation error: Path not found")
        return str(self.directory)

    def delete(self) -> None:
        assert self.registry is not None
        self.registry.models[self.name].remove(self)


class _FakeRegistry:
    def __init__(self) -> None:
        self.models: dict[str, list[_FakeModel]] = {}
        self.python = SimpleNamespace(create_model=self._create)
        self.created: list[dict] = []
        self.fail_upload = False

    def _create(
        self, name: str, metrics: dict, description: str, feature_view: object
    ) -> _FakeModel:
        self.created.append({"name": name, "metrics": metrics})
        model = _FakeModel(name, len(self.models.get(name, [])) + 1, registry=self)
        self.models.setdefault(name, []).append(model)
        return model

    def get_models(self, name: str) -> list[_FakeModel]:
        if name not in self.models:
            raise RuntimeError("model not found")  # what Hopsworks does for unknown names
        return self.models[name]


def test_registry_metrics_and_bundle_round_trip(frame: pd.DataFrame, tmp_path: Path) -> None:
    train, _ = _rows(frame)
    forecaster = train_family("ridge", frame, train, feature_columns(frame), MODEL_TARGETS)[
        "wind_direction_deg"
    ]
    score = run_module.score_forecaster(forecaster, frame, _rows(frame)[1])
    meta = BundleMetadata(
        target="wind_direction_deg",
        family="ridge",
        features=forecaster.features,
        run_id="r",
        reason="test",
        train_start="a",
        train_end="b",
        validation_start="c",
        validation_end="d",
        score=score,
        baseline_rmse=90.0,
        skill_rmse=skill(score.rmse, 90.0),
        interval_coverage=None,
    )
    metrics = registry_metrics(meta)
    assert "r2" not in metrics and metrics["validation_mae"] == metrics["mae"]
    bundle = write_bundle(tmp_path / "b", forecaster, None, {"aqi": [1.0]}, meta)
    loaded, intervals, stored = load_bundle(bundle)
    assert intervals is None and stored["family"] == "ridge"
    np.testing.assert_allclose(loaded.predict(frame), forecaster.predict(frame))


def test_pipeline_registers_once_then_keeps_the_champion(
    frame: pd.DataFrame, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Acceptance: a rerun on the same data does not promote."""
    registry = _FakeRegistry()
    project = SimpleNamespace(get_model_registry=lambda: registry)
    monkeypatch.setattr(run_module, "load_frame", lambda _path: (frame, project, None))
    out = tmp_path / "out"
    downloads: list[Path] = []
    original = ModelRegistry.download

    def download(self: ModelRegistry, model: _FakeModel):  # copy-free "download"
        downloads.append(model.directory)
        return original(self, model)

    monkeypatch.setattr(ModelRegistry, "download", download)

    first = run_module.run(None, ["ridge", "lightgbm"], "test", True, "run-1", out)
    assert all(d.promoted and d.registered_version == 1 for d in first.decisions)
    # Climatology is a scored reference for every target but never a candidate.
    assert sum(s.family == "climatology" for s in first.scores) == len(MODEL_TARGETS)
    assert all(d.climatology_rmse is not None for d in first.decisions)
    assert not any(d.best_family == "climatology" for d in first.decisions)
    assert len(registry.created) == len(MODEL_TARGETS)
    # Bundles are uploaded from MODELS_DIR/<target>; keep a copy per version for the rerun.
    for models in registry.models.values():
        kept = tmp_path / "registry" / f"{models[0].name}_v1"
        shutil.copytree(models[0].directory, kept)
        models[0].directory = kept

    second = run_module.run(None, ["ridge", "lightgbm"], "test", True, "run-2", out)
    assert not any(d.promoted for d in second.decisions)
    assert all(d.champion_version == 1 and "kept" in d.decision for d in second.decisions)
    assert len(registry.created) == len(MODEL_TARGETS)  # nothing new registered
    assert len(downloads) == len(MODEL_TARGETS)
    summary = (out / run_module.SUMMARY_FILE).read_text(encoding="utf-8")
    assert summary.count("kept") == len(MODEL_TARGETS) and "Climatology RMSE" in summary
    assert (out / run_module.COMPARISON_FILE).exists() and (out / run_module.BASELINE_FILE).exists()


def test_climatology_predicts_the_training_mean_for_each_hour(frame: pd.DataFrame) -> None:
    from src.training.models import ClimatologyForecaster

    train, _ = _rows(frame)
    reference = ClimatologyForecaster(TARGETS_BY_NAME["temperature_c"], []).fit(frame, train)
    prediction = reference.predict(frame)[:, 0]
    target_hour = (frame["timestamp"] + pd.Timedelta(hours=24)).dt.hour
    expected = frame.loc[train].groupby(target_hour.loc[train])["target_temperature_c_24h"].mean()
    np.testing.assert_allclose(prediction, expected.loc[target_hour].to_numpy())


def _wind_direction_meta(frame: pd.DataFrame, tmp_path: Path) -> tuple[BundleMetadata, Path]:
    """A small real bundle (Ridge, wind direction) and its metadata, for registry tests."""
    train, validation = _rows(frame)
    forecaster = train_family("ridge", frame, train, feature_columns(frame), MODEL_TARGETS)[
        "wind_direction_deg"
    ]
    score = run_module.score_forecaster(forecaster, frame, validation)
    meta = BundleMetadata(
        target="wind_direction_deg",
        family="ridge",
        features=forecaster.features,
        run_id="r",
        reason="test",
        train_start="a",
        train_end="b",
        validation_start="c",
        validation_end="d",
        score=score,
        baseline_rmse=90.0,
        skill_rmse=skill(score.rmse, 90.0),
        interval_coverage=None,
    )
    return meta, write_bundle(tmp_path / "bundle", forecaster, None, {"aqi": [1.0]}, meta)


def test_a_failed_upload_leaves_no_version_behind(frame: pd.DataFrame, tmp_path: Path) -> None:
    """1 Jan 2027: the connection dropped during model.save and left a version without files."""
    fake = _FakeRegistry()
    registry = ModelRegistry(SimpleNamespace(get_model_registry=lambda: fake))
    meta, bundle = _wind_direction_meta(frame, tmp_path)
    assert registry.register(meta, bundle) == 1

    fake.fail_upload = True
    with pytest.raises(ConnectionError):
        registry.register(meta, bundle)
    assert [m.version for m in registry.versions("wind_direction_deg")] == [1]


def test_readers_skip_a_version_without_files(frame: pd.DataFrame, tmp_path: Path) -> None:
    """The Forecast Agent and training use the newest version that downloads, not a broken one."""
    from src.agents.store import RegistryModels

    fake = _FakeRegistry()
    project = SimpleNamespace(get_model_registry=lambda: fake)
    registry = ModelRegistry(project)
    meta, bundle = _wind_direction_meta(frame, tmp_path)
    registry.register(meta, bundle)
    name = fake.created[0]["name"]
    fake.models[name].append(_FakeModel(name, 2, registry=fake))  # registered, no files

    assert registry.latest("wind_direction_deg").version == 2
    usable = registry.newest_usable("wind_direction_deg")
    assert usable is not None and usable[0].version == 1

    loaded = RegistryModels(project)("wind_direction_deg")
    assert loaded is not None and loaded.version == 1

    _, validation = _rows(frame)
    champion, forecaster, score = run_module._champion(
        registry, TARGETS_BY_NAME["wind_direction_deg"], frame, validation
    )
    assert champion.version == 1 and forecaster is not None and score is not None


def test_no_usable_version_means_no_model(tmp_path: Path) -> None:
    fake = _FakeRegistry()
    registry = ModelRegistry(SimpleNamespace(get_model_registry=lambda: fake))
    assert registry.newest_usable("aqi") is None  # never registered
    fake.models["aerix_aqi"] = [_FakeModel("aerix_aqi", 1, registry=fake)]  # only a broken one
    assert registry.newest_usable("aqi") is None
