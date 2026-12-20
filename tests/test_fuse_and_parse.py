import numpy as np
import pandas as pd
import pytest

from src.ingestion import fetchers
from src.ingestion.fuse import combine, fuse, to_raw


def frame(hours, **cols):
    idx = pd.date_range("2025-01-01", periods=hours, freq="h", tz="UTC", name="timestamp")
    return pd.DataFrame(cols, index=idx, dtype=float)


def test_fuse_one_row_per_hour_with_each_column_from_its_source():
    om = frame(4, temperature_c=[1, 2, 3, 4], uv_index=[0, 0, 1, 1])
    ow = frame(4, pm2_5=[10, 20, 30, 40], temperature_c=[99, 99, 99, 99])
    ow = ow.drop(index=ow.index[2])  # OpenWeather missed an hour
    wide = fuse(to_raw({"openmeteo": om, "openweather": ow}))
    assert len(wide) == 4 and wide.index.is_unique
    assert wide["temperature_c"].tolist() == [1, 2, 3, 4]  # weather from Open-Meteo, not OW
    assert np.isnan(wide["pm2_5"].iloc[2])  # the gap is visible to imputation


def test_to_raw_has_stable_columns_and_drops_duplicate_hours():
    ow = frame(3, pm2_5=[1, 2, 3])
    ow = pd.concat([ow, ow.iloc[[-1]]])
    raw = to_raw({"openweather": ow, "aqicn": pd.DataFrame()})
    assert list(raw.columns[:4]) == ["city", "timestamp", "source", "station"]
    assert len(raw) == 3 and set(raw["source"]) == {"openweather"}
    assert raw["temperature_c"].dtype == float


def test_combine_prefers_later_frames():
    a, b = frame(2, x=[1, 2]), frame(2, x=[np.nan, 5])
    assert combine(a, b)["x"].tolist() == [1, 5]


def test_parse_openmeteo():
    payload = {
        "hourly": {
            "time": ["2025-01-01T00:00", "2025-01-01T01:00"],
            "temperature_2m": [10.5, None],
            "relative_humidity_2m": [80, 81],
            "precipitation": [0, 0.2],
            "wind_speed_10m": [5, 6],
            "wind_direction_10m": [90, 180],
        }
    }
    out = fetchers.parse_openmeteo(payload, fetchers.OPENMETEO_WEATHER_VARS)
    assert list(out.columns) == list(fetchers.OPENMETEO_WEATHER_VARS.values())
    assert str(out.index.tz) == "UTC" and np.isnan(out["temperature_c"].iloc[1])


def test_parse_openweather_air():
    payload = {
        "list": [
            {
                "dt": 1735689600,
                "main": {"aqi": 5},
                "components": {"pm2_5": 300.1, "pm10": 350, "no2": 20, "o3": 10, "co": 1, "so2": 2},
            }
        ]
    }
    out = fetchers.parse_openweather_air(payload)
    assert out["pm2_5"].iloc[0] == 300.1 and out["ow_aqi_index"].iloc[0] == 5
    assert out.index[0] == pd.Timestamp("2025-01-01", tz="UTC")


def test_parse_openweather_weather_converts_wind_to_kmh():
    payload = {"dt": 1735689600, "main": {"temp": 12, "humidity": 90}, "wind": {"speed": 10}}
    out = fetchers.parse_openweather_weather(payload)
    assert out["wind_speed_kmh"].iloc[0] == pytest.approx(36.0)
    assert out["precipitation_mm"].iloc[0] == 0.0


def test_parse_aqicn_handles_missing_reading():
    payload = {
        "status": "ok",
        "data": {"aqi": "-", "time": {"iso": "2025-01-01T10:00:00+05:30"}, "city": {"name": "X"}},
    }
    out = fetchers.parse_aqicn(payload)
    assert np.isnan(out["aqi"].iloc[0]) and out["station"].iloc[0] == "X"
    assert out.index[0] == pd.Timestamp("2025-01-01 04:00", tz="UTC")


def test_parse_aqicn_error_raises():
    with pytest.raises(RuntimeError):
        fetchers.parse_aqicn({"status": "error", "data": "Invalid key"})


def test_date_chunks_cover_range_without_overlap():
    from datetime import date

    chunks = list(fetchers.date_chunks(date(2025, 1, 1), date(2025, 3, 1), 30))
    assert chunks[0][0] == date(2025, 1, 1) and chunks[-1][1] == date(2025, 3, 1)
    assert all(
        b[0] == a[1] + pd.Timedelta(days=1) for a, b in zip(chunks, chunks[1:], strict=False)
    )


def test_zero_particulates_become_missing_but_zero_ozone_is_kept():
    om = frame(3, temperature_c=[1, 2, 3])
    ow = frame(3, pm2_5=[50, 0, 60], pm10=[80, 0, 90], o3=[0, 0, 5])
    wide = fuse(to_raw({"openmeteo": om, "openweather": ow}))
    assert np.isnan(wide["pm2_5"].iloc[1]) and np.isnan(wide["pm10"].iloc[1])
    assert wide["o3"].tolist() == [0, 0, 5]


def test_parse_openweather_air_accepts_fractional_index():
    payload = {"list": [{"dt": 1, "main": {"aqi": 4.33}, "components": {"pm2_5": 1.0}}]}
    assert fetchers.parse_openweather_air(payload)["ow_aqi_index"].iloc[0] == pytest.approx(4.33)


def test_failed_requests_never_show_the_api_key(monkeypatch):
    import requests

    class Boom:
        def get(self, url, params, timeout):
            raise requests.ConnectionError(f"Max retries exceeded with url: {url}?appid=SECRET123")

    monkeypatch.setattr(fetchers, "_session", lambda: Boom())
    with pytest.raises(fetchers.FetchError) as info:
        fetchers._get_json("https://example.org/x", {"appid": "SECRET123", "lat": 1})
    assert "SECRET123" not in str(info.value) and "***" in str(info.value)
    assert info.value.__cause__ is None and info.value.__suppress_context__
