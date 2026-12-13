"""Raw records per source, and fusion into one row per hourly timestamp."""

from __future__ import annotations

import pandas as pd

from src.config import BASE_COLUMNS, CONFIG, EXTRA_COLUMNS, POLLUTANT_COLUMNS, WEATHER_COLUMNS

# Value columns of the `weather_raw` feature group; a source fills the ones it provides.
RAW_VALUE_COLUMNS: tuple[str, ...] = (
    *WEATHER_COLUMNS,
    "uv_index",
    "aqi",
    *POLLUTANT_COLUMNS,
    "co",
    "so2",
    "ow_aqi_index",
)

RAW_KEY = ["city", "timestamp", "source"]

# Which source supplies each fused column (source priority). The other sources' values are
# added as separate columns from EXTRA_COLUMNS.
SOURCE_OF_COLUMN: dict[str, str] = {
    **dict.fromkeys(WEATHER_COLUMNS, "openmeteo"),
    "uv_index": "openmeteo",
    **dict.fromkeys(POLLUTANT_COLUMNS, "openweather"),
}


def combine(*frames: pd.DataFrame) -> pd.DataFrame:
    """Merge frames on timestamp; later frames win where both have a value."""
    out = pd.DataFrame()
    for frame in frames:
        frame = frame[~frame.index.duplicated(keep="last")]
        out = frame.combine_first(out) if not out.empty else frame
    return out.sort_index()


def to_raw(sources: dict[str, pd.DataFrame], city: str | None = None) -> pd.DataFrame:
    """Stack per-source frames into `weather_raw` rows (one row per city, timestamp, source)."""
    rows = []
    for source, frame in sources.items():
        if frame.empty:
            continue
        frame = frame[~frame.index.duplicated(keep="last")]
        out = frame.reindex(columns=[*RAW_VALUE_COLUMNS, "station"])
        out["station"] = out["station"].fillna("").astype(str)
        out[list(RAW_VALUE_COLUMNS)] = out[list(RAW_VALUE_COLUMNS)].astype(float)
        out = out.reset_index()
        out["timestamp"] = out["timestamp"].astype("datetime64[us, UTC]")  # Hopsworks precision
        out.insert(0, "source", source)
        out.insert(0, "city", city or CONFIG.city.name)
        rows.append(out)
    raw = pd.concat(rows, ignore_index=True)
    return raw[["city", "timestamp", "source", "station", *RAW_VALUE_COLUMNS]]


def merge_raw(stored: pd.DataFrame, fresh: pd.DataFrame) -> pd.DataFrame:
    """Merge rows read back from `weather_raw` with freshly fetched ones, cell by cell.

    Fresh values win, but a fresh row never blanks a stored value. The hourly job needs this
    because live-only values (AQICN, OpenWeather current weather) are fetched for the current
    hour only, while it re-writes the last days of rows.
    """
    if stored.empty:
        return fresh
    stored = stored.copy()
    stored["timestamp"] = pd.to_datetime(stored["timestamp"], utc=True).astype(
        fresh["timestamp"].dtype
    )
    stored = stored.reindex(columns=fresh.columns)
    merged = fresh.set_index(RAW_KEY).combine_first(stored.set_index(RAW_KEY))
    merged["station"] = merged["station"].fillna("").astype(str)
    return merged.reset_index()[fresh.columns].sort_values(RAW_KEY, ignore_index=True)


def _column(raw: pd.DataFrame, source: str, column: str) -> pd.Series:
    part = raw.loc[raw["source"] == source, ["timestamp", column]]
    return part.drop_duplicates("timestamp", keep="last").set_index("timestamp")[column]


def fuse(raw: pd.DataFrame) -> pd.DataFrame:
    """One row per hour over a complete hourly index, taking each column from its source.

    Hours that no source covered appear as NaN rows, so imputation can see every gap. The
    hourly range is set by the primary sources, not by the live-only extras.
    """
    columns = {c: _column(raw, SOURCE_OF_COLUMN[c], c) for c in BASE_COLUMNS}
    wide = mask_invalid(pd.DataFrame(columns))
    full = pd.date_range(wide.index.min(), wide.index.max(), freq="h", name="timestamp")
    wide = wide.reindex(full)
    for name, (source, column) in EXTRA_COLUMNS.items():
        wide[name] = _column(raw, source, column).reindex(full)
    return wide


def mask_invalid(wide: pd.DataFrame) -> pd.DataFrame:
    """Turn physically impossible readings into NaN so imputation replaces them.

    PM2.5/PM10 of exactly 0 never happen in Lahore (1st percentile ≈ 15 µg/m³) and appear in
    a handful of OpenWeather history rows. O3 of 0 is kept: night-time NO titration is real.
    """
    out = wide.copy()
    for column in ("pm2_5", "pm10"):
        out.loc[out[column] <= 0, column] = float("nan")
    return out
