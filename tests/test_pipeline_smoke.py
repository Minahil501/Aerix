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
