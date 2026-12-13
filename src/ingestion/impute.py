"""Gap filling for the fused hourly series.

Order per column, each step only touching values still missing:
1. Gaps of at most ``max_gap_h`` hours with data on both sides: linear interpolation
   (wind direction is interpolated through sin/cos so 350° → 10° passes 0°, not 180°).
2. The same hour on the previous day.
3. The seasonal mean for that (month, hour of day), then the hour-of-day mean, then the
   column mean, computed from the data being imputed.

Every filled value sets ``is_imputed_<column> = True``.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.config import CONFIG


def _short_gap_mask(missing: pd.Series, max_gap_h: int) -> pd.Series:
    run_id = (missing != missing.shift()).cumsum()
    run_len = missing.groupby(run_id).transform("sum")
    return missing & (run_len <= max_gap_h)


def _interpolate(series: pd.Series, circular: bool) -> pd.Series:
    if not circular:
        return series.interpolate(method="time", limit_area="inside")
    rad = np.deg2rad(series)
    sin = np.sin(rad).interpolate(method="time", limit_area="inside")
    cos = np.cos(rad).interpolate(method="time", limit_area="inside")
    return pd.Series(np.rad2deg(np.arctan2(sin, cos)) % 360, index=series.index)


def _seasonal_fill(series: pd.Series, circular: bool) -> pd.Series:
    idx = series.index
    if circular:  # mean direction through sin/cos
        rad = np.deg2rad(series)
        sin, cos = _seasonal_fill(np.sin(rad), False), _seasonal_fill(np.cos(rad), False)
        filled = pd.Series(np.rad2deg(np.arctan2(sin, cos)) % 360, index=idx)
        return series.fillna(filled)
    by_month_hour = series.groupby([idx.month, idx.hour]).transform("mean")
    by_hour = series.groupby(idx.hour).transform("mean")
    return series.fillna(by_month_hour).fillna(by_hour).fillna(series.mean())


def impute(
    df: pd.DataFrame, columns: tuple[str, ...], max_gap_h: int | None = None
) -> pd.DataFrame:
    """Fill gaps in ``columns`` and add ``is_imputed_<column>`` flags.

    ``df`` must have a complete hourly DatetimeIndex (as returned by ``fuse``).
    """
    max_gap_h = CONFIG.ingestion.max_interpolation_gap_h if max_gap_h is None else max_gap_h
    out = df.copy()
    for column in columns:
        series = out[column]
        missing = series.isna()
        circular = column == "wind_direction_deg"

        short = _short_gap_mask(missing, max_gap_h)
        series = series.where(~short, _interpolate(series, circular))
        series = series.fillna(series.shift(24))
        series = _seasonal_fill(series, circular)

        out[column] = series
        out[f"is_imputed_{column}"] = missing & series.notna()
    return out
