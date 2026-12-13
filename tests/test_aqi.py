import numpy as np
import pandas as pd
import pytest

from src.ingestion.aqi import (
    NO2_1H_PPB_BREAKPOINTS,
    PM2_5_BREAKPOINTS,
    PM10_BREAKPOINTS,
    nowcast,
    sub_index,
    ugm3_to_ppb,
    us_epa_aqi,
)


@pytest.mark.parametrize(
    ("pm25", "expected"),
    [(0.0, 0), (9.0, 50), (9.1, 51), (35.4, 100), (35.5, 101), (12.0, 56), (500.0, 500)],
)
def test_pm25_breakpoints(pm25, expected):
    assert sub_index([pm25], PM2_5_BREAKPOINTS, decimals=1)[0] == expected


def test_pm25_truncates_before_lookup():
    # 9.05 truncates to 9.0 (index 50) instead of falling between rows
    assert sub_index([9.05], PM2_5_BREAKPOINTS, decimals=1)[0] == 50


def test_pm10_and_no2_edges():
    assert sub_index([154], PM10_BREAKPOINTS, decimals=0)[0] == 100
    assert sub_index([155], PM10_BREAKPOINTS, decimals=0)[0] == 101
    assert sub_index([100], NO2_1H_PPB_BREAKPOINTS, decimals=0)[0] == 100


def test_nan_stays_nan():
    assert np.isnan(sub_index([np.nan], PM2_5_BREAKPOINTS, decimals=1)[0])


def test_ppb_conversion():
    assert ugm3_to_ppb([100.0], "o3")[0] == pytest.approx(50.94, abs=0.01)
    assert ugm3_to_ppb([100.0], "no2")[0] == pytest.approx(53.14, abs=0.01)


def test_nowcast_of_constant_series_is_constant():
    s = pd.Series([40.0] * 24)
    assert nowcast(s).iloc[11:].tolist() == pytest.approx([40.0] * 13)


def test_nowcast_weights_recent_hours_more():
    rising = pd.Series([10.0] * 11 + [100.0])
    nc = nowcast(rising).iloc[-1]
    assert rising.mean() < nc < 100.0


def test_nowcast_needs_two_of_last_three_hours():
    s = pd.Series([50.0] * 10 + [np.nan, np.nan])
    assert np.isnan(nowcast(s).iloc[-1])


def test_aqi_is_max_sub_index():
    n = 24
    df = pd.DataFrame(
        {
            "pm2_5": [35.4] * n,  # 100
            "pm10": [54.0] * n,  # 50
            "o3": [0.0] * n,
            "no2": [0.0] * n,
        }
    )
    assert us_epa_aqi(df).iloc[-1] == 100


def test_aqi_is_nan_until_all_pollutants_have_history():
    n = 12
    df = pd.DataFrame({"pm2_5": [300.0] * n, "pm10": [0.0] * n, "o3": [0.0] * n, "no2": [0.0] * n})
    aqi = us_epa_aqi(df)
    assert aqi.iloc[:5].isna().all()  # 8h O3 mean needs 6 hours
    assert aqi.iloc[-1] > 300
