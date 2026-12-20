"""HTTP clients for Open-Meteo, OpenWeather and AQICN.

Every fetcher returns a DataFrame indexed by an hourly, tz-aware UTC ``timestamp``. Responses
are validated with Pydantic models so a changed API fails loudly instead of silently.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from functools import lru_cache
from typing import Any

import pandas as pd
import requests
from pydantic import BaseModel, Field
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from src.config import CONFIG, Secrets, get_secrets

logger = logging.getLogger(__name__)

OPENMETEO_WEATHER_VARS = {
    "temperature_2m": "temperature_c",
    "relative_humidity_2m": "humidity_pct",
    "precipitation": "precipitation_mm",
    "wind_speed_10m": "wind_speed_kmh",
    "wind_direction_10m": "wind_direction_deg",
}
OPENMETEO_AIR_VARS = {"uv_index": "uv_index"}


# ---------------------------------------------------------------- response models


class OpenMeteoResponse(BaseModel):
    """Hourly block of an Open-Meteo response: ``time`` plus one list per variable."""

    hourly: dict[str, list[Any]]


class OWComponents(BaseModel):
    """OpenWeather pollutant concentrations in µg/m³."""

    pm2_5: float | None = None
    pm10: float | None = None
    no2: float | None = None
    o3: float | None = None
    co: float | None = None
    so2: float | None = None


class OWAirMain(BaseModel):
    aqi: float  # OpenWeather's own 1-5 index; a few history rows carry fractions (e.g. 4.33)


class OWAirItem(BaseModel):
    dt: int
    main: OWAirMain
    components: OWComponents


class OWAirResponse(BaseModel):
    items: list[OWAirItem] = Field(alias="list")


class OWWeatherMain(BaseModel):
    temp: float
    humidity: float


class OWWind(BaseModel):
    speed: float  # m/s with units=metric
    deg: float | None = None


class OWCurrentWeather(BaseModel):
    dt: int
    main: OWWeatherMain
    wind: OWWind
    rain: dict[str, float] | None = None


class AqicnTime(BaseModel):
    iso: str


class AqicnCity(BaseModel):
    name: str


class AqicnData(BaseModel):
    aqi: int | str  # "-" when the station has no reading
    time: AqicnTime
    city: AqicnCity


class AqicnResponse(BaseModel):
    status: str
    data: AqicnData | str


# ---------------------------------------------------------------- HTTP


@lru_cache
def _session() -> requests.Session:
    retry = Retry(
        total=CONFIG.ingestion.max_retries,
        backoff_factor=2,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET",),
    )
    session = requests.Session()
    session.mount("https://", HTTPAdapter(max_retries=retry))
    return session


_SECRET_PARAMS = ("appid", "token")


class FetchError(RuntimeError):
    """An HTTP request failed; the message never contains API keys."""


def _redact(text: str, params: dict[str, Any]) -> str:
    for name in _SECRET_PARAMS:
        if params.get(name):
            text = text.replace(str(params[name]), "***")
    return text


def _get_json(url: str, params: dict[str, Any]) -> Any:
    try:
        resp = _session().get(url, params=params, timeout=CONFIG.ingestion.request_timeout_s)
        resp.raise_for_status()
    except requests.RequestException as exc:
        # requests puts the full URL (with the key) in its messages: redact, drop the chain.
        raise FetchError(_redact(f"{type(exc).__name__}: {exc}", params)) from None
    return resp.json()


def _hourly_utc(values: pd.Series | pd.Index) -> pd.DatetimeIndex:
    return pd.DatetimeIndex(pd.to_datetime(values, utc=True)).floor("h")


def date_chunks(start: date, end: date, days: int) -> Iterator[tuple[date, date]]:
    """Split [start, end] into consecutive inclusive date ranges of at most ``days`` days."""
    cursor = start
    while cursor <= end:
        stop = min(cursor + timedelta(days=days - 1), end)
        yield cursor, stop
        cursor = stop + timedelta(days=1)


# ---------------------------------------------------------------- Open-Meteo


def parse_openmeteo(payload: dict[str, Any], variables: dict[str, str]) -> pd.DataFrame:
    """Turn an Open-Meteo ``hourly`` block into a frame with our column names."""
    hourly = OpenMeteoResponse.model_validate(payload).hourly
    frame = pd.DataFrame({ours: hourly.get(theirs) for theirs, ours in variables.items()})
    frame.index = _hourly_utc(hourly["time"])
    frame.index.name = "timestamp"
    return frame.astype(float)


def _openmeteo(
    url: str,
    variables: dict[str, str],
    start: date | None,
    end: date | None,
    past_days: int | None,
) -> pd.DataFrame:
    params: dict[str, Any] = {
        "latitude": CONFIG.city.lat,
        "longitude": CONFIG.city.lon,
        "hourly": ",".join(variables),
        "timezone": "GMT",
        "wind_speed_unit": "kmh",
    }
    if past_days is not None:
        params |= {"past_days": past_days, "forecast_days": 1}
        return parse_openmeteo(_get_json(url, params), variables)
    if start is None or end is None:
        raise ValueError("give either past_days or both start and end")
    frames = []
    for lo, hi in date_chunks(start, end, CONFIG.ingestion.backfill_chunk_days * 3):
        params |= {"start_date": lo.isoformat(), "end_date": hi.isoformat()}
        frames.append(parse_openmeteo(_get_json(url, params), variables))
    return pd.concat(frames)


def fetch_openmeteo_weather(
    *, start: date | None = None, end: date | None = None, past_days: int | None = None
) -> pd.DataFrame:
    """Hourly temperature, humidity, precipitation and wind.

    With ``past_days`` it uses the live forecast API (past hours plus today); with dates it
    uses the historical-forecast API, which archives the same model output, so backfill and
    live data come from one source.
    """
    url = (
        CONFIG.ingestion.openmeteo_forecast_url
        if past_days is not None
        else CONFIG.ingestion.openmeteo_history_url
    )
    return _openmeteo(url, OPENMETEO_WEATHER_VARS, start, end, past_days)


def fetch_openmeteo_gust_forecast(days: int = 3) -> pd.DataFrame:
    """Open-Meteo's own hourly forecast of 10 m wind gusts (km/h), today onwards, UTC.

    Used only by the Alert Agent's gust rule: our models forecast the hourly mean wind, and
    gusts have no stored history to train on.
    """
    params: dict[str, Any] = {
        "latitude": CONFIG.city.lat,
        "longitude": CONFIG.city.lon,
        "hourly": "wind_gusts_10m",
        "timezone": "GMT",
        "wind_speed_unit": "kmh",
        "forecast_days": days,
    }
    payload = _get_json(CONFIG.ingestion.openmeteo_forecast_url, params)
    return parse_openmeteo(payload, {"wind_gusts_10m": "wind_gust_kmh"})


def fetch_openmeteo_uv(
    *, start: date | None = None, end: date | None = None, past_days: int | None = None
) -> pd.DataFrame:
    """Hourly UV index from the Open-Meteo air-quality API (CAMS; history from Aug 2022)."""
    url = CONFIG.ingestion.openmeteo_air_quality_url
    return _openmeteo(url, OPENMETEO_AIR_VARS, start, end, past_days)


# ---------------------------------------------------------------- OpenWeather


def _ow_key(secrets: Secrets | None) -> str:
    key = (secrets or get_secrets()).openweather_api_key
    if key is None:
        raise RuntimeError("OPENWEATHER_API_KEY is not set")
    return key.get_secret_value()


def parse_openweather_air(payload: dict[str, Any]) -> pd.DataFrame:
    """Turn an OpenWeather air-pollution response into hourly pollutant rows (µg/m³)."""
    items = OWAirResponse.model_validate(payload).items
    rows = [{**i.components.model_dump(), "ow_aqi_index": float(i.main.aqi)} for i in items]
    frame = pd.DataFrame(rows, columns=[*OWComponents.model_fields, "ow_aqi_index"])
    frame.index = _hourly_utc(pd.to_datetime([i.dt for i in items], unit="s", utc=True))
    frame.index.name = "timestamp"
    return frame.astype(float)


def fetch_openweather_air(
    start: datetime, end: datetime, secrets: Secrets | None = None
) -> pd.DataFrame:
    """Hourly pollutants between two UTC datetimes (history API, available from Nov 2020)."""
    url = f"{CONFIG.ingestion.openweather_base_url}/air_pollution/history"
    frames = []
    for lo, hi in date_chunks(start.date(), end.date(), CONFIG.ingestion.backfill_chunk_days):
        lo_ts = max(datetime.combine(lo, datetime.min.time(), start.tzinfo), start)
        hi_ts = min(datetime.combine(hi + timedelta(days=1), datetime.min.time(), end.tzinfo), end)
        params = {
            "lat": CONFIG.city.lat,
            "lon": CONFIG.city.lon,
            "start": int(lo_ts.timestamp()),
            "end": int(hi_ts.timestamp()),
            "appid": _ow_key(secrets),
        }
        frames.append(parse_openweather_air(_get_json(url, params)))
    return pd.concat(frames)


def fetch_openweather_air_current(secrets: Secrets | None = None) -> pd.DataFrame:
    """The current hour's pollutants."""
    url = f"{CONFIG.ingestion.openweather_base_url}/air_pollution"
    params = {"lat": CONFIG.city.lat, "lon": CONFIG.city.lon, "appid": _ow_key(secrets)}
    return parse_openweather_air(_get_json(url, params))


def parse_openweather_weather(payload: dict[str, Any]) -> pd.DataFrame:
    """Turn an OpenWeather current-weather response (units=metric) into one hourly row."""
    w = OWCurrentWeather.model_validate(payload)
    row = {
        "temperature_c": w.main.temp,
        "humidity_pct": w.main.humidity,
        "precipitation_mm": (w.rain or {}).get("1h", 0.0),
        "wind_speed_kmh": w.wind.speed * 3.6,
        "wind_direction_deg": w.wind.deg,
    }
    frame = pd.DataFrame([row], dtype=float)
    frame.index = _hourly_utc(pd.to_datetime([w.dt], unit="s", utc=True))
    frame.index.name = "timestamp"
    return frame


def fetch_openweather_weather_current(secrets: Secrets | None = None) -> pd.DataFrame:
    """Current weather (no history on the free plan; stored in weather_raw as a cross-check)."""
    url = f"{CONFIG.ingestion.openweather_base_url}/weather"
    params = {
        "lat": CONFIG.city.lat,
        "lon": CONFIG.city.lon,
        "units": "metric",
        "appid": _ow_key(secrets),
    }
    return parse_openweather_weather(_get_json(url, params))


# ---------------------------------------------------------------- AQICN


def parse_aqicn(payload: dict[str, Any]) -> pd.DataFrame:
    """Turn an AQICN feed response into one row with the station's AQI and name."""
    resp = AqicnResponse.model_validate(payload)
    if resp.status != "ok" or isinstance(resp.data, str):
        raise RuntimeError(f"AQICN error: {resp.data}")
    try:
        aqi = float(resp.data.aqi)
    except ValueError:  # "-" means no current reading
        aqi = float("nan")
    frame = pd.DataFrame([{"aqi": aqi, "station": resp.data.city.name}])
    frame.index = _hourly_utc([resp.data.time.iso])
    frame.index.name = "timestamp"
    return frame


def fetch_aqicn_current(secrets: Secrets | None = None) -> pd.DataFrame:
    """Nearest live AQICN station to the city (currently Amritsar; see decisions.md)."""
    token = (secrets or get_secrets()).aqicn_token
    if token is None:
        raise RuntimeError("AQICN_TOKEN is not set")
    url = f"{CONFIG.ingestion.aqicn_base_url}/feed/geo:{CONFIG.city.lat};{CONFIG.city.lon}/"
    return parse_aqicn(_get_json(url, {"token": token.get_secret_value()}))
