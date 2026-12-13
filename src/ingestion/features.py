"""Feature engineering and 24h-ahead targets for the `weather_features` group.

Every feature at hour t uses only values at or before t; targets are the values at t + 24h.
The newest ``horizon_h`` rows therefore have null targets: they are the inputs from which
the next 24 hourly forecasts are made.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.config import CONFIG, TARGET_COLUMNS

# Series that get lag, change and rolling features (wind direction goes in as sin/cos).
LAGGED_COLUMNS: tuple[str, ...] = (
    "aqi",
    "temperature_c",
    "humidity_pct",
    "precipitation_mm",
    "wind_speed_kmh",
    "wind_dir_sin",
    "wind_dir_cos",
    "uv_index",
    "pm2_5",
    "pm10",
    "no2",
    "o3",
)


def target_name(column: str) -> str:
    """Name of the 24h-ahead target column for a base column."""
    return f"target_{column}_{CONFIG.features.horizon_h}h"


TARGET_NAMES: tuple[str, ...] = tuple(
    target_name(col) for cols in TARGET_COLUMNS.values() for col in cols
)


def _time_features(index: pd.DatetimeIndex) -> pd.DataFrame:
    local = index.tz_convert(CONFIG.city.timezone)
    out = pd.DataFrame(
        {"hour": local.hour, "day_of_week": local.dayofweek, "month": local.month},
        index=index,
    )
    for name, period in (("hour", 24), ("day_of_week", 7), ("month", 12)):
        angle = 2 * np.pi * out[name] / period
        out[f"{name}_sin"], out[f"{name}_cos"] = np.sin(angle), np.cos(angle)
    return out


def _series_features(series: pd.Series) -> dict[str, pd.Series]:
    cfg = CONFIG.features
    name = series.name
    feats: dict[str, pd.Series] = {}
    for lag in cfg.lags_h:
        feats[f"{name}_lag_{lag}h"] = series.shift(lag)
    feats[f"{name}_diff_1h"] = series - series.shift(1)
    feats[f"{name}_diff_24h"] = series - series.shift(24)
    for window in cfg.rolling_windows_h:
        rolling = series.rolling(window, min_periods=window)
        feats[f"{name}_roll_mean_{window}h"] = rolling.mean()
        feats[f"{name}_roll_std_{window}h"] = rolling.std()
    return feats


def build_features(hourly: pd.DataFrame, city: str | None = None) -> pd.DataFrame:
    """Build the feature table from imputed hourly data that includes ``aqi``.

    ``hourly`` must have a complete hourly DatetimeIndex so every shift is exactly one hour.
    """
    cfg = CONFIG.features
    expected = pd.date_range(hourly.index.min(), hourly.index.max(), freq="h")
    if len(expected) != len(hourly) or not (hourly.index == expected).all():
        raise ValueError("build_features needs a complete, sorted hourly index")

    base = hourly.copy()
    rad = np.deg2rad(base["wind_direction_deg"])
    base["wind_dir_sin"], base["wind_dir_cos"] = np.sin(rad), np.cos(rad)
    threshold = CONFIG.ingestion.rain_threshold_mm
    base["rain"] = (base["precipitation_mm"] >= threshold).astype(float)
    base.loc[base["precipitation_mm"].isna(), "rain"] = np.nan

    parts: dict[str, pd.Series] = {}
    for column in LAGGED_COLUMNS:
        parts |= _series_features(base[column])
    for column in (c for cols in TARGET_COLUMNS.values() for c in cols):
        parts[target_name(column)] = base[column].shift(-cfg.horizon_h)

    features = pd.concat([_time_features(base.index), base, pd.DataFrame(parts)], axis=1)
    features = features.reset_index()
    features["timestamp"] = features["timestamp"].astype("datetime64[us, UTC]")
    features.insert(0, "city", city or CONFIG.city.name)
    return features
