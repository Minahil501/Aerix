import numpy as np
import pandas as pd
import pytest

from src.config import BASE_COLUMNS
from src.ingestion.features import TARGET_NAMES, build_features

HOURS = 24 * 6


def hourly_frame(hours=HOURS, seed=0):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2025-01-01", periods=hours, freq="h", tz="UTC", name="timestamp")
    df = pd.DataFrame({c: rng.uniform(0, 100, hours) for c in BASE_COLUMNS}, index=idx)
    df["wind_direction_deg"] = rng.uniform(0, 360, hours)
    df["aqi"] = np.arange(hours, dtype=float)  # value == position makes alignment visible
    return df


def test_target_is_value_24h_later():
    feats = build_features(hourly_frame())
    for t in (0, 50, HOURS - 25):
        assert feats.loc[t, "target_aqi_24h"] == feats.loc[t + 24, "aqi"]


def test_null_targets_are_exactly_the_newest_24_hours():
    feats = build_features(hourly_frame())
    null_rows = feats[list(TARGET_NAMES)].isna().any(axis=1)
    assert null_rows.sum() == 24
    assert null_rows.iloc[-24:].all()
    assert feats.loc[null_rows, "timestamp"].min() == feats["timestamp"].iloc[-24]


def test_features_do_not_use_future_values():
    df = hourly_frame()
    t = 100
    changed = df.copy()
    changed.iloc[t + 1 :] = changed.iloc[t + 1 :] * 7 + 3  # perturb everything after t
    a, b = build_features(df), build_features(changed)
    feature_cols = [c for c in a.columns if not c.startswith("target_")]
    pd.testing.assert_series_equal(
        a.loc[t, feature_cols], b.loc[t, feature_cols], check_names=False
    )
    assert a.loc[t, "target_aqi_24h"] != b.loc[t, "target_aqi_24h"]  # targets do look ahead


def test_lags_are_time_aligned():
    feats = build_features(hourly_frame())
    assert feats.loc[60, "aqi_lag_24h"] == feats.loc[36, "aqi"]
    assert feats.loc[60, "aqi_lag_1h"] == feats.loc[59, "aqi"]
    assert np.isnan(feats.loc[0, "aqi_lag_1h"])


def test_rain_target_uses_threshold():
    df = hourly_frame()
    df["precipitation_mm"] = 0.0
    df.iloc[30, df.columns.get_loc("precipitation_mm")] = 0.5
    feats = build_features(df)
    assert feats.loc[6, "target_rain_24h"] == 1.0
    assert feats.loc[7, "target_rain_24h"] == 0.0


def test_wind_direction_targets_are_sin_cos():
    feats = build_features(hourly_frame())
    deg = np.rad2deg(np.arctan2(feats["target_wind_dir_sin_24h"], feats["target_wind_dir_cos_24h"]))
    assert (deg.iloc[0] % 360) == pytest.approx(feats.loc[24, "wind_direction_deg"])


def test_time_features_use_pakistan_time():
    feats = build_features(hourly_frame())
    assert feats.loc[0, "hour"] == 5  # 00:00 UTC is 05:00 PKT


def test_gap_in_index_is_rejected():
    df = hourly_frame().drop(index=hourly_frame().index[10])
    with pytest.raises(ValueError, match="complete"):
        build_features(df)
