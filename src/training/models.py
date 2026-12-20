"""Model families behind one interface.

Every forecaster is fitted on a complete hourly frame plus the row labels it may learn from,
and predicts one row per frame row: the value 24 hours after that row. Sequence models
(SARIMAX, LSTM) need the contiguous history, tabular models only the row itself; the shared
signature lets the pipeline, the registry and the explainers treat all families alike.
"""

from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, ClassVar

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier, LGBMRegressor
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, RidgeCV
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from src.config import CONFIG
from src.training.targets import ModelTarget, clip, design_matrix

logger = logging.getLogger(__name__)
FORECASTER_FILE = "forecaster.joblib"


class Forecaster(ABC):
    """A fitted model for one :class:`ModelTarget`."""

    family: ClassVar[str]

    def __init__(self, target: ModelTarget, features: list[str]) -> None:
        self.target = target
        self.features = list(features)
        self.fit_seconds: float | None = None

    @abstractmethod
    def _fit(self, frame: pd.DataFrame, rows: pd.Index) -> None: ...

    @abstractmethod
    def _predict(self, frame: pd.DataFrame) -> np.ndarray:
        """Raw predictions, shape ``(len(frame), len(target.columns))``."""

    def fit(self, frame: pd.DataFrame, rows: pd.Index) -> Forecaster:
        """Fit on ``frame.loc[rows]`` (``frame`` is the complete hourly table)."""
        start = time.perf_counter()
        self._fit(frame, rows)
        self.fit_seconds = round(time.perf_counter() - start, 2)
        logger.info("%s/%s fitted in %.1fs", self.family, self.target.name, self.fit_seconds)
        return self

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        """24h-ahead predictions for every row of ``frame``, clipped to the physical range."""
        return clip(self.target, self._predict(frame))

    def labels(self, frame: pd.DataFrame, rows: pd.Index) -> np.ndarray:
        """Training labels, shape ``(len(rows), len(target.columns))``."""
        return frame.loc[rows, list(self.target.target_columns)].to_numpy(float)

    def save(self, directory: Path) -> Path:
        """Pickle the whole forecaster into ``directory``."""
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / FORECASTER_FILE
        joblib.dump(self, path, compress=3)
        return path

    @staticmethod
    def load(directory: Path) -> Forecaster:
        """Load a forecaster saved with :meth:`save`."""
        return joblib.load(Path(directory) / FORECASTER_FILE)


class ClimatologyForecaster(Forecaster):
    """Reference forecast, never registered: the training average for the target's hour of day.

    For rain this is how often it rained at that hour; for wind direction the mean of the
    sin/cos components (a circular mean). It shows how much a model adds beyond "a typical
    day", which matters where the naive baseline is weak (rain, wind).
    """

    family = "climatology"

    def _fit(self, frame: pd.DataFrame, rows: pd.Index) -> None:
        labels = pd.DataFrame(self.labels(frame, rows), index=rows)
        hour = (
            frame.loc[rows, "timestamp"] + pd.Timedelta(hours=CONFIG.features.horizon_h)
        ).dt.hour
        self.table = labels.groupby(hour.to_numpy()).mean().reindex(range(24))
        self.table = self.table.fillna(labels.mean())

    def _predict(self, frame: pd.DataFrame) -> np.ndarray:
        hour = (frame["timestamp"] + pd.Timedelta(hours=CONFIG.features.horizon_h)).dt.hour
        return self.table.loc[hour.to_numpy()].to_numpy(float)


class TabularForecaster(Forecaster):
    """A scikit-learn style estimator on the engineered features of each row."""

    @abstractmethod
    def _estimator(self) -> Any: ...

    def _fit(self, frame: pd.DataFrame, rows: pd.Index) -> None:
        x = design_matrix(frame.loc[rows], self.features)
        y = self.labels(frame, rows)
        self.estimator = self._estimator()
        if self.target.kind == "classification":
            self.estimator.fit(x, y[:, 0].astype(int))
        elif y.shape[1] == 1:
            self.estimator.fit(x, y[:, 0])
        else:
            self.estimator.fit(x, y)

    def _predict(self, frame: pd.DataFrame) -> np.ndarray:
        x = design_matrix(frame, self.features)
        if self.target.kind == "classification":
            return self.estimator.predict_proba(x)[:, [1]]
        return np.asarray(self.estimator.predict(x), dtype=float).reshape(len(frame), -1)


def _imputer() -> SimpleImputer:
    # keep_empty_features: a column that is all-NaN in training keeps its slot (filled with 0).
    return SimpleImputer(strategy="median", keep_empty_features=True)


class RidgeForecaster(TabularForecaster):
    """Ridge regression (alpha chosen by cross-validation); logistic regression for rain."""

    family = "ridge"

    def _estimator(self) -> Pipeline:
        cfg = CONFIG.training
        if self.target.kind == "classification":
            head: Any = LogisticRegression(C=cfg.logistic_c, max_iter=2000)
        else:
            head = RidgeCV(alphas=cfg.ridge_alphas)
        return Pipeline([("impute", _imputer()), ("scale", StandardScaler()), ("model", head)])


class RandomForestForecaster(TabularForecaster):
    """Random forest (regressor, or classifier for rain)."""

    family = "random_forest"

    def _estimator(self) -> Pipeline:
        cfg = CONFIG.training
        params = {
            "n_estimators": cfg.rf_n_estimators,
            "max_depth": cfg.rf_max_depth,
            "min_samples_leaf": cfg.rf_min_samples_leaf,
            "max_features": cfg.rf_max_features,
            "n_jobs": -1,
            "random_state": cfg.random_state,
        }
        head = (
            RandomForestClassifier(**params)
            if self.target.kind == "classification"
            else RandomForestRegressor(**params)
        )
        return Pipeline([("impute", _imputer()), ("model", head)])


def lgbm_params(**overrides: Any) -> dict[str, Any]:
    """LightGBM settings from the config (also used by the interval models)."""
    cfg = CONFIG.training
    params = {
        "n_estimators": cfg.lgbm_n_estimators,
        "learning_rate": cfg.lgbm_learning_rate,
        "num_leaves": cfg.lgbm_num_leaves,
        "min_child_samples": cfg.lgbm_min_child_samples,
        "reg_lambda": cfg.lgbm_reg_lambda,
        "subsample": cfg.lgbm_subsample,
        "subsample_freq": 1,
        "colsample_bytree": cfg.lgbm_colsample_bytree,
        "random_state": cfg.random_state,
        "verbose": -1,
    }
    return params | overrides


class LightGbmForecaster(TabularForecaster):
    """Gradient-boosted trees; LightGBM handles missing values natively."""

    family = "lightgbm"

    def _estimator(self) -> Any:
        if self.target.kind == "classification":
            return LGBMClassifier(**lgbm_params())
        if self.target.kind == "direction":
            return MultiOutputRegressor(LGBMRegressor(**lgbm_params()))
        return LGBMRegressor(**lgbm_params())


TABULAR_FAMILIES: dict[str, type[TabularForecaster]] = {
    cls.family: cls for cls in (RidgeForecaster, RandomForestForecaster, LightGbmForecaster)
}


def train_family(
    family: str,
    frame: pd.DataFrame,
    rows: pd.Index,
    features: list[str],
    targets: tuple[ModelTarget, ...],
) -> dict[str, Forecaster]:
    """Fit one family for every target it supports; returns ``{target name: forecaster}``."""
    if family in TABULAR_FAMILIES:
        cls = TABULAR_FAMILIES[family]
        return {t.name: cls(t, features).fit(frame, rows) for t in targets}
    if family == "sarimax":
        from src.training.sarimax import SarimaxForecaster

        supported = [t for t in targets if t.kind != "classification"]
        return {t.name: SarimaxForecaster(t, features).fit(frame, rows) for t in supported}
    if family == "lstm":
        from src.training.lstm import train_lstm

        return train_lstm(frame, rows, targets)
    raise ValueError(f"unknown model family: {family}")
