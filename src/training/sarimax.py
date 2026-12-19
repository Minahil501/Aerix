"""SARIMAX: ARMA errors around deterministic daily and yearly Fourier terms.

The model is ``y_t = x_t·β + e_t`` with ARMA(p, q) errors ``e_t`` and ``x_t`` = constant +
sin/cos harmonics of the hour of day and the day of year. Because ``x`` is known ahead, the
24h-ahead forecast from any origin ``t`` is

    ŷ_{t+24} = x_{t+24}·β + Z · T^24 · a_{t|t}

where ``a_{t|t}`` is the Kalman-filtered state at ``t``, and ``Z`` and ``T`` are the design
and transition matrices. One filter pass over the series gives the forecast from every
origin at once, instead of re-running the model per hour.
"""

from __future__ import annotations

import warnings

import numpy as np
import pandas as pd
from statsmodels.tsa.statespace.sarimax import SARIMAX

from src.config import CONFIG
from src.training.models import Forecaster

_HOURS_PER_YEAR = 24 * 365.25


def fourier_terms(timestamps: pd.Series | pd.DatetimeIndex) -> np.ndarray:
    """Constant + daily and yearly sin/cos harmonics for each timestamp (UTC)."""
    cfg = CONFIG.training
    ts = pd.DatetimeIndex(timestamps)
    hours = (ts - pd.Timestamp("2000-01-01", tz="UTC")) / pd.Timedelta(hours=1)
    hours = np.asarray(hours, dtype=float)
    columns = [np.ones_like(hours)]
    for period, harmonics in (
        (24.0, cfg.sarimax_daily_harmonics),
        (_HOURS_PER_YEAR, cfg.sarimax_yearly_harmonics),
    ):
        for k in range(1, harmonics + 1):
            angle = 2 * np.pi * k * hours / period
            columns += [np.sin(angle), np.cos(angle)]
    return np.column_stack(columns)


def _model(endog: np.ndarray, exog: np.ndarray) -> SARIMAX:
    return SARIMAX(endog, exog=exog, order=CONFIG.training.sarimax_order, trend="n")


def forecast_every_origin(
    endog: np.ndarray, timestamps: pd.Series, params: np.ndarray, horizon_h: int
) -> np.ndarray:
    """``horizon_h``-step-ahead forecast from every time step (one value per step)."""
    exog = fourier_terms(timestamps)
    model = _model(endog, exog)
    result = model.filter(params)
    state = result.filter_results.filtered_state  # (k_states, n)
    design = result.filter_results.design[:, :, 0]  # (1, k_states)
    transition = result.filter_results.transition[:, :, 0]  # (k_states, k_states)
    propagated = design @ np.linalg.matrix_power(transition, horizon_h) @ state
    future = pd.DatetimeIndex(timestamps) + pd.Timedelta(hours=horizon_h)
    beta = params[: exog.shape[1]]
    return fourier_terms(future) @ beta + propagated.ravel()


class SarimaxForecaster(Forecaster):
    """One SARIMAX per predicted column (wind direction: one for sin, one for cos)."""

    family = "sarimax"

    def _fit(self, frame: pd.DataFrame, rows: pd.Index) -> None:
        # Fit on the contiguous series up to the last training row (values at or before t).
        history = frame.loc[: rows.max()]
        exog = fourier_terms(history["timestamp"])
        self.params: dict[str, np.ndarray] = {}
        for column in self.target.columns:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")  # convergence chatter from statsmodels
                fitted = _model(history[column].to_numpy(float), exog).fit(disp=False, maxiter=200)
            self.params[column] = np.asarray(fitted.params, dtype=float)

    def _predict(self, frame: pd.DataFrame) -> np.ndarray:
        horizon = CONFIG.features.horizon_h
        columns = [
            forecast_every_origin(
                frame[column].to_numpy(float), frame["timestamp"], self.params[column], horizon
            )
            for column in self.target.columns
        ]
        return np.column_stack(columns)
