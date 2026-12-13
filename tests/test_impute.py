import numpy as np
import pandas as pd
import pytest

from src.ingestion.impute import impute


def hourly(values, start="2025-01-01", name="temperature_c"):
    idx = pd.date_range(start, periods=len(values), freq="h", tz="UTC", name="timestamp")
    return pd.DataFrame({name: values}, index=idx, dtype=float)


def test_short_gap_is_interpolated_and_flagged():
    df = hourly([0.0, np.nan, np.nan, 3.0])
    out = impute(df, ("temperature_c",), max_gap_h=3)
    assert out["temperature_c"].tolist() == pytest.approx([0, 1, 2, 3])
    assert out["is_imputed_temperature_c"].tolist() == [False, True, True, False]


def test_long_gap_uses_same_hour_previous_day():
    day1 = list(range(24))
    day2 = [np.nan] * 5 + [100.0] * 19
    out = impute(hourly([float(v) for v in day1] + day2), ("temperature_c",), max_gap_h=3)
    assert out["temperature_c"].iloc[24:29].tolist() == pytest.approx([0, 1, 2, 3, 4])
    assert out["is_imputed_temperature_c"].iloc[24:29].all()


def test_no_previous_day_falls_back_to_seasonal_mean():
    # gap at the very start: no left neighbour and no previous day
    values = [np.nan] * 5 + [10.0] * 43  # 2 days; hour 0-4 of day 2 = 10
    out = impute(hourly(values), ("temperature_c",), max_gap_h=3)
    assert out["temperature_c"].iloc[:5].tolist() == pytest.approx([10.0] * 5)
    assert out["is_imputed_temperature_c"].iloc[:5].all()


def test_observed_values_are_never_changed():
    values = [1.0, np.nan, 5.0, 7.0]
    out = impute(hourly(values), ("temperature_c",), max_gap_h=3)
    assert out["temperature_c"].iloc[[0, 2, 3]].tolist() == [1.0, 5.0, 7.0]
    assert not out["is_imputed_temperature_c"].iloc[[0, 2, 3]].any()


def test_wind_direction_interpolates_through_north():
    df = hourly([350.0, np.nan, 10.0], name="wind_direction_deg")
    out = impute(df, ("wind_direction_deg",), max_gap_h=3)
    filled = out["wind_direction_deg"].iloc[1]
    assert min(filled, 360 - filled) == pytest.approx(0, abs=1e-6)  # not 180
