"""Shared steps of the backfill and hourly jobs: collect raw data, then build features."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

import pandas as pd

from src.config import BASE_COLUMNS, CONFIG
from src.ingestion import fetchers
from src.ingestion.aqi import us_epa_aqi
from src.ingestion.features import build_features
from src.ingestion.fuse import combine, fuse, to_raw
from src.ingestion.impute import impute

logger = logging.getLogger(__name__)


def _optional(name: str, fetch) -> pd.DataFrame:
    """Run a fetch whose source is a nice-to-have; log and continue if it fails."""
    try:
        return fetch()
    except Exception as exc:  # noqa: BLE001 - one optional source must not stop the run
        logger.warning("Optional source %s failed: %s", name, exc)
        return pd.DataFrame()


def collect_raw(start: datetime, end: datetime) -> pd.DataFrame:
    """Fetch every source for [start, end] (UTC hours) and return `weather_raw` rows.

    Open-Meteo history comes from the historical-forecast API, topped up with the live API's
    last days so the newest hours are always present. Open-Meteo and OpenWeather pollution
    are required; AQICN and OpenWeather current weather are optional.
    """
    past_days = CONFIG.ingestion.live_window_days
    recent = end - start <= timedelta(days=past_days)

    weather = fetchers.fetch_openmeteo_weather(past_days=past_days)
    uv = fetchers.fetch_openmeteo_uv(past_days=past_days)
    if not recent:
        weather = combine(
            fetchers.fetch_openmeteo_weather(start=start.date(), end=end.date()), weather
        )
        uv = combine(fetchers.fetch_openmeteo_uv(start=start.date(), end=end.date()), uv)
    openmeteo = combine(weather, uv)

    air = combine(
        fetchers.fetch_openweather_air(start, end),
        _optional("openweather_air_current", fetchers.fetch_openweather_air_current),
    )
    air["aqi"] = us_epa_aqi(air.reindex(pd.date_range(air.index.min(), air.index.max(), freq="h")))
    openweather = combine(
        air, _optional("openweather_weather", fetchers.fetch_openweather_weather_current)
    )
    aqicn = _optional("aqicn", fetchers.fetch_aqicn_current)

    raw = to_raw({"openmeteo": openmeteo, "openweather": openweather, "aqicn": aqicn})
    in_window = (raw["timestamp"] >= start) & (raw["timestamp"] <= end)
    return raw[in_window].reset_index(drop=True)


def build(raw: pd.DataFrame) -> pd.DataFrame:
    """Fuse, impute, compute AQI and engineer features from `weather_raw` rows."""
    hourly = impute(fuse(raw), BASE_COLUMNS)
    hourly["aqi"] = us_epa_aqi(hourly)
    return build_features(hourly)


def log_summary(raw: pd.DataFrame, features: pd.DataFrame) -> None:
    """Log row counts, time range and imputation share per column."""
    logger.info(
        "raw rows: %s (%s), feature rows: %s, %s -> %s",
        len(raw),
        raw["source"].value_counts().to_dict(),
        len(features),
        features["timestamp"].min(),
        features["timestamp"].max(),
    )
    flags = [c for c in features.columns if c.startswith("is_imputed_")]
    share = (features[flags].mean() * 100).round(1)
    logger.info("imputed %%: %s", {k.removeprefix("is_imputed_"): v for k, v in share.items()})
