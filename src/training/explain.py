"""Explanations for the production model of each target.

* LightGBM / Random Forest: SHAP TreeExplainer.
* Ridge / logistic: exact linear SHAP, ``coef · (x - mean)`` on the standardised inputs.
* LSTM: permutation importance (global only): how much validation RMSE grows when one
  input series is shuffled.
* SARIMAX: no feature attribution; its inputs are the series' own past and the calendar.

Global importance is the mean |SHAP| per feature over a validation sample. Per-forecast
explanations cover the newest rows (the inputs of the next 24 hourly forecasts).
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import shap
from pydantic import BaseModel
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import Pipeline

from src.config import CONFIG
from src.training.evaluate import score_target
from src.training.models import Forecaster, TabularForecaster
from src.training.targets import design_matrix, to_scoring_units, truth

logger = logging.getLogger(__name__)
TOP_PER_FORECAST = 5


class Contribution(BaseModel):
    """One feature's push on one prediction."""

    feature: str
    value: float | None
    shap: float


class LatestExplanation(BaseModel):
    """Why the model made one of the next forecasts."""

    issued_for: str  # timestamp of the input row (UTC)
    target_time: str  # the hour being forecast (input row + 24h, UTC)
    output: str  # model output, e.g. target_aqi_24h
    base_value: float  # forecast = base_value + sum of all SHAP values (in model units)
    top: list[Contribution]


class Explanation(BaseModel):
    """Contents of ``artifacts/shap/<target>.json``."""

    target: str
    family: str
    method: str  # shap_tree | shap_linear | permutation | none
    units: str
    note: str | None = None
    global_importance: list[dict[str, float | str]]
    latest: list[LatestExplanation] = []


# --- SHAP per model output -----------------------------------------------------------------


def _tree_shap(model: Any, data: pd.DataFrame, index: int | None) -> tuple[np.ndarray, float]:
    """SHAP matrix (rows x features) and base value; ``index`` picks a 3-D output slice
    (``None`` = the last one, i.e. the positive class of a classifier)."""
    explainer = shap.TreeExplainer(model)
    values = explainer.shap_values(data, check_additivity=False)
    if isinstance(values, list):
        values = np.stack(values, axis=-1)
    values = np.asarray(values, dtype=float)
    expected = np.atleast_1d(np.asarray(explainer.expected_value, dtype=float))
    if values.ndim == 3:
        k = values.shape[2] - 1 if index is None else index
        return values[:, :, k], float(expected[k])
    return values, float(expected[0])


def _linear_shap(
    forecaster: TabularForecaster, data: pd.DataFrame, background: pd.DataFrame
) -> list[tuple[np.ndarray, float]]:
    """Exact SHAP for a linear model with an independent (mean) background."""
    steps = forecaster.estimator.named_steps

    def prepare(frame: pd.DataFrame) -> np.ndarray:
        return steps["scale"].transform(steps["impute"].transform(frame))

    x, mean = prepare(data), prepare(background).mean(axis=0)
    coefs = np.atleast_2d(steps["model"].coef_)
    intercepts = np.atleast_1d(steps["model"].intercept_)
    return [
        ((x - mean) * coef, float(intercept + coef @ mean))
        for coef, intercept in zip(coefs, intercepts, strict=True)
    ]


def _shap_by_output(
    forecaster: TabularForecaster, data: pd.DataFrame, background: pd.DataFrame
) -> list[tuple[str, np.ndarray, float]]:
    """(output column, SHAP matrix, base value) for each model output."""
    outputs = forecaster.target.target_columns
    if forecaster.family == "ridge":
        parts = _linear_shap(forecaster, data, background)
        return [(o, m, b) for o, (m, b) in zip(outputs, parts, strict=True)]

    model = forecaster.estimator
    if isinstance(model, Pipeline):  # Random Forest: imputer -> forest
        data = pd.DataFrame(model.named_steps["impute"].transform(data), columns=data.columns)
        model = model.named_steps["model"]
    if isinstance(model, MultiOutputRegressor):  # LightGBM wind direction: one model each
        return [
            (o, *_tree_shap(m, data, None)) for o, m in zip(outputs, model.estimators_, strict=True)
        ]
    if len(outputs) > 1:  # one multi-output forest: a single SHAP pass, sliced per output
        explainer = shap.TreeExplainer(model)
        values = np.asarray(explainer.shap_values(data, check_additivity=False), dtype=float)
        expected = np.atleast_1d(explainer.expected_value)
        return [(o, values[:, :, i], float(expected[i])) for i, o in enumerate(outputs)]
    return [(outputs[0], *_tree_shap(model, data, None))]


# --- explainers ------------------------------------------------------------------------------


def _units(forecaster: Forecaster) -> str:
    if forecaster.target.kind == "classification":
        return "probability" if forecaster.family == "random_forest" else "log-odds"
    if forecaster.target.kind == "direction":
        return "wind sin/cos component"
    return forecaster.target.name


def _top_global(features: list[str], importance: np.ndarray) -> list[dict[str, float | str]]:
    order = np.argsort(importance)[::-1][: CONFIG.training.shap_top_features]
    return [{"feature": features[i], "importance": float(importance[i])} for i in order]


def explain_tabular(
    forecaster: TabularForecaster,
    frame: pd.DataFrame,
    sample_rows: pd.Index,
    latest_rows: pd.Index,
) -> Explanation:
    """Global SHAP importance on ``sample_rows``; per-forecast SHAP on ``latest_rows``."""
    features = forecaster.features
    sample = design_matrix(frame.loc[sample_rows], features)
    latest = design_matrix(frame.loc[latest_rows], features)
    both = pd.concat([sample, latest])
    parts = _shap_by_output(forecaster, both, sample)

    n = len(sample)
    importance = np.mean([np.abs(m[:n]).mean(axis=0) for _, m, _ in parts], axis=0)
    horizon = pd.Timedelta(hours=CONFIG.features.horizon_h)
    latest_explanations = []
    for output, matrix, base in parts:
        for i, row in enumerate(latest_rows):
            contributions = matrix[n + i]
            ts = frame.at[row, "timestamp"]
            top = np.argsort(np.abs(contributions))[::-1][:TOP_PER_FORECAST]
            latest_explanations.append(
                LatestExplanation(
                    issued_for=ts.isoformat(),
                    target_time=(ts + horizon).isoformat(),
                    output=output,
                    base_value=base,
                    top=[
                        Contribution(
                            feature=features[j],
                            value=None if pd.isna(latest.iat[i, j]) else float(latest.iat[i, j]),
                            shap=float(contributions[j]),
                        )
                        for j in top
                    ],
                )
            )
    return Explanation(
        target=forecaster.target.name,
        family=forecaster.family,
        method="shap_linear" if forecaster.family == "ridge" else "shap_tree",
        units=_units(forecaster),
        global_importance=_top_global(features, importance),
        latest=latest_explanations,
    )


def explain_permutation(
    forecaster: Forecaster, frame: pd.DataFrame, validation_rows: pd.Index
) -> Explanation:
    """Global permutation importance: RMSE increase when one input series is shuffled."""
    target = forecaster.target
    positions = frame.index.get_indexer(validation_rows)
    y = truth(target, frame.loc[validation_rows])

    def rmse(data: pd.DataFrame) -> float:
        pred = to_scoring_units(target, forecaster.predict(data)[positions])
        return score_target(target.name, y, pred).rmse

    base = rmse(frame)
    rng = np.random.default_rng(CONFIG.training.random_state)
    increases = []
    for column in forecaster.features:
        shuffled = frame.copy()
        shuffled[column] = rng.permutation(shuffled[column].to_numpy())
        increases.append(rmse(shuffled) - base)
    return Explanation(
        target=target.name,
        family=forecaster.family,
        method="permutation",
        units=f"increase in validation RMSE ({target.name})",
        note="Permutation importance is global only; per-forecast attributions need SHAP.",
        global_importance=_top_global(forecaster.features, np.asarray(increases)),
    )


def explain(
    forecaster: Forecaster,
    frame: pd.DataFrame,
    validation_rows: pd.Index,
    latest_rows: pd.Index,
) -> Explanation:
    """Pick the right explainer for the forecaster's family."""
    if isinstance(forecaster, TabularForecaster):
        n = min(CONFIG.training.shap_sample_rows, len(validation_rows))
        rng = np.random.default_rng(CONFIG.training.random_state)
        sample = pd.Index(np.sort(rng.choice(validation_rows.to_numpy(), size=n, replace=False)))
        return explain_tabular(forecaster, frame, sample, latest_rows)
    if forecaster.family == "lstm":
        return explain_permutation(forecaster, frame, validation_rows)
    return Explanation(
        target=forecaster.target.name,
        family=forecaster.family,
        method="none",
        units="",
        note="SARIMAX uses only the series' own past and calendar terms: no feature attribution.",
        global_importance=[],
    )


# --- output ----------------------------------------------------------------------------------


def save_explanation(explanation: Explanation, directory: Path) -> Path:
    """Write ``<target>.json`` and, when there is an importance ranking, ``<target>.png``."""
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{explanation.target}.json"
    path.write_text(explanation.model_dump_json(indent=1) + "\n", encoding="utf-8")
    if explanation.global_importance:
        _plot(explanation, directory / f"{explanation.target}.png")
    return path


def _plot(explanation: Explanation, path: Path) -> None:
    """Horizontal bar chart of the top features (one series, so one colour)."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    items = explanation.global_importance[:15][::-1]
    fig, ax = plt.subplots(figsize=(8, 0.32 * len(items) + 1.3))
    ax.barh(
        [str(i["feature"]) for i in items],
        [float(i["importance"]) for i in items],
        color="#257de0",
        height=0.62,
    )
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color("#c2c2c2")
    ax.tick_params(colors="#666666", labelsize=8.5)
    ax.grid(axis="x", color="#e7e7e7", linewidth=0.6)
    ax.set_axisbelow(True)
    is_shap = explanation.method.startswith("shap")
    ax.set_xlabel(
        f"mean |SHAP value| ({explanation.units})" if is_shap else explanation.units,
        color="#666666",
    )
    ax.set_title(
        f"{explanation.target}: what drives the forecast ({explanation.family})",
        loc="left",
        fontsize=10.5,
        fontweight="bold",
        color="#191919",
    )
    fig.tight_layout()
    fig.savefig(path, dpi=150, bbox_inches="tight", facecolor="#ffffff")
    plt.close(fig)
