"""Forecast Agent (no LLM): the newest features + the registry's model per target -> 24h.

Each of the newest 24 feature rows predicts its value 24 hours later, so the newest 24 rows
give the forecast for the next 24 hours. Regression targets also get their calibrated
P10/P90 band. Wind gusts come from Open-Meteo's own forecast (used by the gust alert rule).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from src.agents.state import ForecastPoint, MetricForecast
from src.config import CONFIG
from src.training.intervals import IntervalModel, band
from src.training.models import Forecaster
from src.training.targets import MODEL_TARGETS, to_scoring_units

logger = logging.getLogger(__name__)

# Model target -> (forecast key, label, unit, scale to display units).
SERIES: dict[str, tuple[str, str, str, float]] = {
    "aqi": ("aqi", "AQI", "US AQI", 1.0),
    "temperature_c": ("temperature_c", "Temperature", "°C", 1.0),
    "precipitation_mm": ("precipitation_mm", "Rain amount", "mm", 1.0),
    "rain": ("rain_probability_pct", "Rain chance", "%", 100.0),
    "humidity_pct": ("humidity_pct", "Humidity", "%", 1.0),
    "uv_index": ("uv_index", "UV index", "UV index", 1.0),
    "wind_speed_kmh": ("wind_speed_kmh", "Wind speed", "km/h", 1.0),
    "wind_direction_deg": ("wind_direction_deg", "Wind direction", "°", 1.0),
}
GUST_KEY = "wind_gust_kmh"
GUST_SOURCE = "open_meteo_forecast"
SNAPSHOT_COLUMNS: tuple[str, ...] = (
    "aqi",
    "temperature_c",
    "humidity_pct",
    "precipitation_mm",
    "uv_index",
    "wind_speed_kmh",
    "wind_direction_deg",
    "pm2_5",
    "pm10",
    "no2",
    "o3",
)


@dataclass
class LoadedModel:
    """A registered model ready to predict, plus what the Drift Agent needs from its bundle."""

    forecaster: Forecaster
    intervals: IntervalModel | None
    version: int | None
    # ``metadata.json`` (training window, validation score) and ``psi_bins.json`` of the bundle.
    meta: dict[str, Any] = field(default_factory=dict)
    psi_bins: dict[str, list[float]] = field(default_factory=dict)


ModelLoader = Callable[[str], LoadedModel | None]


def complete_hours(frame: pd.DataFrame) -> pd.DataFrame:
    """Sorted, one row per hour; missing hours become empty rows (models impute them)."""
    frame = frame.sort_values("timestamp").drop_duplicates("timestamp", keep="last")
    hours = pd.date_range(frame["timestamp"].min(), frame["timestamp"].max(), freq="h")
    out = frame.set_index("timestamp").reindex(hours)
    out.index.name = "timestamp"
    return out.reset_index()


def snapshot(frame: pd.DataFrame) -> tuple[pd.Timestamp, dict[str, float | None]]:
    """Current conditions: the newest hour's base values."""
    row = frame.iloc[-1]
    values = {
        c: (None if pd.isna(row.get(c)) else round(float(row[c]), 2))
        for c in SNAPSHOT_COLUMNS
        if c in frame.columns
    }
    return row["timestamp"], values


def _points(
    times: pd.Series, value: np.ndarray, lower: np.ndarray | None, upper: np.ndarray | None
) -> list[ForecastPoint]:
    points = []
    for i, moment in enumerate(times):
        if not np.isfinite(value[i]):
            continue
        points.append(
            ForecastPoint(
                target_time=moment.to_pydatetime(),
                value=round(float(value[i]), 3),
                lower=None if lower is None else round(float(lower[i]), 3),
                upper=None if upper is None else round(float(upper[i]), 3),
            )
        )
    return points


def forecast_models(
    frame: pd.DataFrame, load: ModelLoader
) -> tuple[dict[str, MetricForecast], dict[str, str], list[str]]:
    """Forecasts per series, model versions per target, and errors (missing models)."""
    horizon = CONFIG.features.horizon_h
    frame = complete_hours(frame)
    newest = slice(len(frame) - horizon, len(frame))
    times = frame["timestamp"].iloc[newest] + pd.Timedelta(hours=horizon)
    forecasts: dict[str, MetricForecast] = {}
    versions: dict[str, str] = {}
    errors: list[str] = []
    for target in MODEL_TARGETS:
        model = load(target.name)
        if model is None:
            errors.append(f"forecast: no registered model for {target.name}")
            continue
        key, label, unit, scale = SERIES[target.name]
        raw = model.forecaster.predict(frame)
        value = to_scoring_units(target, raw)[newest] * scale
        lower = upper = None
        if model.intervals is not None:
            lo, hi = model.intervals.predict(frame)
            lower, upper = band(value, lo[newest] * scale, hi[newest] * scale)
        forecasts[key] = MetricForecast(
            metric=key,
            label=label,
            unit=unit,
            model_name=model.forecaster.family,
            model_version=model.version,
            points=_points(times, value, lower, upper),
        )
        versions[target.name] = f"{model.forecaster.family} v{model.version}"
        logger.info("Forecast %s with %s v%s", key, model.forecaster.family, model.version)
    return forecasts, versions, errors


def gust_forecast(gusts: pd.DataFrame, times: list[pd.Timestamp]) -> MetricForecast | None:
    """Open-Meteo's gust forecast at the same target hours as the model forecasts."""
    if gusts.empty or GUST_KEY not in gusts:
        return None
    values = gusts[GUST_KEY].reindex(pd.DatetimeIndex(times)).to_numpy(float)
    points = _points(pd.Series(times), values, None, None)
    if not points:
        return None
    return MetricForecast(
        metric=GUST_KEY,
        label="Wind gusts",
        unit="km/h",
        model_name=GUST_SOURCE,
        model_version=None,
        points=points,
    )
