"""End-to-end smoke test of the ingestion pipeline on a small fixture (no network)."""

import numpy as np
import pandas as pd

from src.config import EXTRA_COLUMNS
from src.ingestion.features import TARGET_NAMES
from src.ingestion.fuse import merge_raw, to_raw
from src.ingestion.pipeline import build

HOURS = 24 * 5


def fixture_sources(seed=1):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2025-11-01", periods=HOURS, freq="h", tz="UTC", name="timestamp")
    openmeteo = pd.DataFrame(
        {
            "temperature_c": rng.normal(20, 5, HOURS),
            "humidity_pct": rng.uniform(30, 90, HOURS),
            "precipitation_mm": rng.choice([0.0, 0.0, 0.0, 1.2], HOURS),
            "wind_speed_kmh": rng.uniform(0, 20, HOURS),
            "wind_direction_deg": rng.uniform(0, 360, HOURS),
            "uv_index": np.clip(rng.normal(3, 2, HOURS), 0, None),
        },
        index=idx,
    )
    openweather = pd.DataFrame(
        {
            "pm2_5": rng.uniform(40, 250, HOURS),
            "pm10": rng.uniform(80, 400, HOURS),
            "no2": rng.uniform(5, 40, HOURS),
            "o3": rng.uniform(0, 100, HOURS),
        },
        index=idx,
    ).drop(index=idx[[10, 11, 50, 51, 52, 53, 54]])  # a short and a long gap
    openweather.loc[idx[-1], "temperature_c"] = 18.0  # current weather on the newest hour
    aqicn = pd.DataFrame({"aqi": [180.0], "station": ["Test"]}, index=idx[[-2]])
    return {"openmeteo": openmeteo, "openweather": openweather, "aqicn": aqicn}


def test_end_to_end_build():
    feats = build(to_raw(fixture_sources()))

    assert len(feats) == HOURS and feats["timestamp"].is_unique
    assert feats[list(TARGET_NAMES)].isna().any(axis=1).sum() == 24
    assert feats["aqi"].iloc[24:].between(0, 500).all()
    assert feats["is_imputed_pm2_5"].sum() == 7
    assert set(EXTRA_COLUMNS) <= set(feats.columns)
    assert feats["aqicn_aqi"].notna().sum() == 1
    assert feats["ow_temperature_c"].iloc[-1] == 18.0


def test_merge_raw_keeps_stored_live_only_values():
    sources = fixture_sources()
    stored = to_raw(sources)
    stored["timestamp"] = stored["timestamp"].dt.tz_localize(None)  # as Hopsworks returns it
    fresh_sources = dict(sources)
    fresh_sources["openweather"] = sources["openweather"].drop(columns="temperature_c")
    fresh = to_raw({k: v for k, v in fresh_sources.items() if k != "aqicn"})

    merged = merge_raw(stored, fresh)

    assert len(merged) == len(stored)
    newest_ow = merged[merged["source"] == "openweather"].iloc[-1]
    assert newest_ow["temperature_c"] == 18.0  # not blanked by the fresh row
    assert (merged["source"] == "aqicn").sum() == 1


def test_live_run_fetches_only_recent_pollution_and_leaves_aqi_warmup_blank(monkeypatch):
    """OpenWeather's history API fails for hours older than ~3 days, so the hourly job asks
    for the newest 2 days only; older hours come from stored `weather_raw` rows."""
    from datetime import UTC, datetime, timedelta

    from src.ingestion import fetchers, pipeline

    end = datetime(2026, 12, 21, 6, tzinfo=UTC)
    start = end - timedelta(days=7)
    hours = pd.date_range(start, end, freq="h", name="timestamp")
    requested = []

    def fake_air(lo, hi, secrets=None):
        requested.append((lo, hi))
        idx = pd.date_range(lo, hi, freq="h", name="timestamp")
        return pd.DataFrame({"pm2_5": 80.0, "pm10": 150.0, "no2": 20.0, "o3": 30.0}, index=idx)

    weather = pd.DataFrame({"temperature_c": 15.0, "uv_index": 1.0}, index=hours)
    monkeypatch.setattr(
        fetchers, "fetch_openmeteo_weather", lambda **kw: weather[["temperature_c"]]
    )
    monkeypatch.setattr(fetchers, "fetch_openmeteo_uv", lambda **kw: weather[["uv_index"]])
    monkeypatch.setattr(fetchers, "fetch_openweather_air", fake_air)
    for name in ("fetch_openweather_air_current", "fetch_openweather_weather_current"):
        monkeypatch.setattr(fetchers, name, lambda: pd.DataFrame())
    monkeypatch.setattr(fetchers, "fetch_aqicn_current", lambda: pd.DataFrame())

    raw = pipeline.collect_raw(start, end)
    assert requested == [(end - timedelta(days=2), end)]
    ow = raw[raw["source"] == "openweather"].set_index("timestamp").sort_index()
    warmup = ow.index < ow.index.min() + pd.Timedelta(hours=pipeline.AQI_WARMUP_H)
    assert ow.loc[warmup, "aqi"].isna().all() and ow.loc[~warmup, "aqi"].notna().all()
    assert raw.loc[raw["source"] == "openmeteo", "timestamp"].min() == start  # weather: 7 days
