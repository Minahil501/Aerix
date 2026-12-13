"""US EPA Air Quality Index from pollutant concentrations.

OpenWeather reports PM2.5, PM10, O3 and NO2 in µg/m³ (hourly). The EPA AQI uses:

* PM2.5, PM10: NowCast (12-hour weighted average, the EPA method for hourly reporting),
  truncated to 0.1 µg/m³ (PM2.5) and 1 µg/m³ (PM10); 2024 PM2.5 breakpoints.
* O3: 8-hour mean in ppb, truncated to 1 ppb. Above 200 ppb the EPA switches to the
  1-hour O3 table; we cap the sub-index at 300 instead (rare at ground level in Lahore).
* NO2: 1-hour value in ppb, truncated to 1 ppb.

Gases are converted with ppb = µg/m³ × 24.45 / molar mass (25 °C, 1 atm). Each sub-index is
the linear interpolation inside its breakpoint row, rounded to an integer; the AQI is the
highest sub-index, and NaN when any sub-index is missing (e.g. the first hours of a series,
before NowCast and the 8h O3 mean have enough history). Sources: EPA "Technical Assistance
Document for the Reporting of Daily Air Quality" (2024) and the AirNow NowCast description.
"""

from __future__ import annotations

import warnings

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

# (concentration low, concentration high, index low, index high)
Breakpoints = tuple[tuple[float, float, int, int], ...]

PM2_5_BREAKPOINTS: Breakpoints = (
    (0.0, 9.0, 0, 50),
    (9.1, 35.4, 51, 100),
    (35.5, 55.4, 101, 150),
    (55.5, 125.4, 151, 200),
    (125.5, 225.4, 201, 300),
    (225.5, 325.4, 301, 500),
)
PM10_BREAKPOINTS: Breakpoints = (
    (0, 54, 0, 50),
    (55, 154, 51, 100),
    (155, 254, 101, 150),
    (255, 354, 151, 200),
    (355, 424, 201, 300),
    (425, 604, 301, 500),
)
O3_8H_PPB_BREAKPOINTS: Breakpoints = (
    (0, 54, 0, 50),
    (55, 70, 51, 100),
    (71, 85, 101, 150),
    (86, 105, 151, 200),
    (106, 200, 201, 300),
)
NO2_1H_PPB_BREAKPOINTS: Breakpoints = (
    (0, 53, 0, 50),
    (54, 100, 51, 100),
    (101, 360, 101, 150),
    (361, 649, 151, 200),
    (650, 1249, 201, 300),
    (1250, 2049, 301, 500),
)

MOLAR_VOLUME_L = 24.45
MOLAR_MASS = {"o3": 48.00, "no2": 46.01}


def ugm3_to_ppb(values: pd.Series | np.ndarray, gas: str) -> np.ndarray:
    """Convert a gas concentration from µg/m³ to ppb at 25 °C."""
    return np.asarray(values, dtype=float) * MOLAR_VOLUME_L / MOLAR_MASS[gas]


def sub_index(
    concentration: pd.Series | np.ndarray, breakpoints: Breakpoints, decimals: int
) -> np.ndarray:
    """EPA sub-index for each concentration; NaN stays NaN, values above the table get its top."""
    c = np.asarray(concentration, dtype=float)
    scale = 10.0**decimals
    c = np.floor(c * scale + 1e-9) / scale  # EPA truncation; epsilon guards float error
    out = np.full(c.shape, np.nan)
    for c_lo, c_hi, i_lo, i_hi in breakpoints:
        row = (c >= c_lo) & (c <= c_hi)
        out[row] = (i_hi - i_lo) / (c_hi - c_lo) * (c[row] - c_lo) + i_lo
    top_c, top_i = breakpoints[-1][1], breakpoints[-1][3]
    out[c > top_c] = top_i  # beyond the table: the top index (500, or 300 for 8h O3)
    return np.round(out)


def nowcast(series: pd.Series, hours: int = 12, min_weight: float = 0.5) -> pd.Series:
    """EPA NowCast of an hourly series (index must be a complete hourly range).

    Needs at least 2 of the 3 most recent hours; returns NaN otherwise.
    """
    values = series.to_numpy(dtype=float)
    padded = np.concatenate([np.full(hours - 1, np.nan), values])
    window = sliding_window_view(padded, hours)[:, ::-1]  # column 0 = current hour
    valid = ~np.isnan(window)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN windows
        c_max = np.nanmax(window, axis=1)
        c_min = np.nanmin(window, axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        weight = np.where(c_max > 0, np.maximum(c_min / c_max, min_weight), 1.0)
    powers = weight[:, None] ** np.arange(hours)[None, :]
    num = np.where(valid, powers * np.nan_to_num(window), 0.0).sum(axis=1)
    den = np.where(valid, powers, 0.0).sum(axis=1)
    enough = valid[:, :3].sum(axis=1) >= 2
    with np.errstate(divide="ignore", invalid="ignore"):
        result = np.where(enough & (den > 0), num / den, np.nan)
    return pd.Series(result, index=series.index, name=series.name)


def us_epa_aqi(pollutants: pd.DataFrame) -> pd.Series:
    """US EPA AQI per hour from columns pm2_5, pm10, o3, no2 (µg/m³, complete hourly index)."""
    o3_8h = pd.Series(ugm3_to_ppb(pollutants["o3"], "o3"), index=pollutants.index)
    o3_8h = o3_8h.rolling(8, min_periods=6).mean()
    subs = np.column_stack(
        [
            sub_index(nowcast(pollutants["pm2_5"]), PM2_5_BREAKPOINTS, decimals=1),
            sub_index(nowcast(pollutants["pm10"]), PM10_BREAKPOINTS, decimals=0),
            sub_index(o3_8h, O3_8H_PPB_BREAKPOINTS, decimals=0),
            sub_index(ugm3_to_ppb(pollutants["no2"], "no2"), NO2_1H_PPB_BREAKPOINTS, decimals=0),
        ]
    )
    # NaN unless every sub-index exists: at the start of a series NowCast and the 8h O3 mean
    # lack history, and a max over the remaining pollutants would understate the AQI.
    aqi = subs.max(axis=1)
    return pd.Series(aqi, index=pollutants.index, name="aqi")
