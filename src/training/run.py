"""Training pipeline: train every family, compare with the baseline, promote, explain.

Usage:
    uv run python -m src.training.run [--reason schedule|drift|manual]
                                      [--features artifacts/features.parquet]
                                      [--families ridge lightgbm ...] [--no-register]

Steps:
 1. Load the feature view `weather_training_view` (or a local Parquet export).
 2. Chronological split: last 15% of labelled hours = validation, 24h gap before it.
 3. Fit every family; score every target on the validation window (same rows for all).
 4. LightGBM P10/P90 interval models; their coverage on validation.
 5. For each target, the best family (lowest RMSE) challenges the registry's production
    version on the same validation rows, and is registered only if it is clearly better.
 6. Explain each target's production model (SHAP / permutation importance).
 7. Write artifacts/model_comparison.json, artifacts/training_summary.md and artifacts/shap/.
"""

from __future__ import annotations

import argparse
import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pandas as pd
from pydantic import BaseModel

from src import hopsworks_client
from src.config import CONFIG
from src.ingestion.features import TARGET_NAMES
from src.logging.setup import configure_logging
from src.training.baseline import (
    BASELINE_PATH,
    MODEL_NAME,
    Window,
    add_target_imputed,
    build_report,
)
from src.training.data import chronological_split, load_features, prepare
from src.training.evaluate import TargetScore, score_target
from src.training.explain import explain, save_explanation
from src.training.intervals import IntervalModel, coverage
from src.training.models import Forecaster, train_family
from src.training.psi import PSI_FILE, training_bins
from src.training.registry import BundleMetadata, ModelRegistry, should_promote, skill, write_bundle
from src.training.targets import (
    MODEL_TARGETS,
    ModelTarget,
    feature_columns,
    to_scoring_units,
    truth,
)

logger = logging.getLogger(__name__)

ARTIFACTS = Path("artifacts")
COMPARISON_PATH = ARTIFACTS / "model_comparison.json"
SUMMARY_PATH = ARTIFACTS / "training_summary.md"
SHAP_DIR = ARTIFACTS / "shap"
MODELS_DIR = ARTIFACTS / "models"


class FamilyScore(TargetScore):
    """A family's validation score for one target."""

    family: str
    skill_rmse: float | None
    fit_seconds: float | None = None


class TargetDecision(BaseModel):
    """Best challenger vs the production model for one target."""

    target: str
    best_family: str
    best_rmse: float
    baseline_rmse: float
    skill_rmse: float | None
    interval_coverage: float | None
    interval_mean_width: float | None
    champion_version: int | None
    champion_family: str | None
    champion_rmse: float | None
    promoted: bool
    registered_version: int | None
    production_family: str
    decision: str


class ModelComparison(BaseModel):
    """Contents of ``artifacts/model_comparison.json``."""

    generated_at: datetime
    run_id: str
    reason: str
    train: Window
    validation: Window
    n_features: int
    families: list[str]
    failed_families: dict[str, str]
    scores: list[FamilyScore]
    decisions: list[TargetDecision]


# --- data ------------------------------------------------------------------------------------


def load_frame(features_path: Path | None) -> tuple[pd.DataFrame, Any, Any]:
    """The complete hourly feature table, plus the Hopsworks project and feature view."""
    project = fv = None
    if features_path is None:
        cfg = CONFIG.feature_store
        project = hopsworks_client.login()
        fv = project.get_feature_store().get_feature_view(cfg.training_view, cfg.view_version)
        frame = prepare(fv.query.read())
        logger.info("Read %s rows from feature view %s", len(frame), cfg.training_view)
    else:
        frame = load_features(features_path)
        logger.info("Read %s rows from %s", len(frame), features_path)
    expected = pd.date_range(frame["timestamp"].min(), frame["timestamp"].max(), freq="h")
    if len(expected) != len(frame):
        raise ValueError(
            f"feature table is not complete hourly ({len(frame)} of {len(expected)} hours)"
        )
    return add_target_imputed(frame), project, fv


def split_rows(frame: pd.DataFrame) -> tuple[pd.Index, pd.Index]:
    """Row labels of the training and validation windows (labelled rows only)."""
    labeled = frame[frame[list(TARGET_NAMES)].notna().all(axis=1)]
    train, validation = chronological_split(labeled)
    in_train = frame["timestamp"].isin(train["timestamp"])
    in_validation = frame["timestamp"].isin(validation["timestamp"])
    return frame.index[in_train], frame.index[in_validation]


def _window(frame: pd.DataFrame, rows: pd.Index) -> Window:
    ts = frame.loc[rows, "timestamp"]
    return Window(start=ts.min(), end=ts.max(), rows=len(rows))


# --- scoring ---------------------------------------------------------------------------------


def score_forecaster(
    forecaster: Forecaster, frame: pd.DataFrame, validation_rows: pd.Index
) -> TargetScore:
    """Score a forecaster on the validation rows (predicting from the full hourly frame)."""
    target = forecaster.target
    positions = frame.index.get_indexer(validation_rows)
    prediction = to_scoring_units(target, forecaster.predict(frame)[positions])
    imputed = frame.loc[validation_rows, f"target_imputed_{target.name}"].to_numpy(bool)
    return score_target(target.name, truth(target, frame.loc[validation_rows]), prediction, imputed)


def _champion(
    registry: ModelRegistry | None, target: ModelTarget, frame: pd.DataFrame, rows: pd.Index
) -> tuple[Any, Forecaster | None, TargetScore | None]:
    """The production model and its score on today's validation rows (None if unusable)."""
    if registry is None:
        return None, None, None
    model = registry.latest(target.name)
    if model is None:
        return None, None, None
    try:
        forecaster, _, _ = registry.download(model)
        return model, forecaster, score_forecaster(forecaster, frame, rows)
    except Exception:
        logger.exception(
            "Could not evaluate %s v%s; treating as no champion", model.name, model.version
        )
        return model, None, None


# --- pipeline --------------------------------------------------------------------------------


def run(
    features_path: Path | None,
    families: list[str],
    reason: str,
    register: bool,
    run_id: str,
) -> ModelComparison:
    """Train, compare, promote and explain. Returns the comparison that is also written."""
    frame, project, feature_view = load_frame(features_path)
    train_rows, validation_rows = split_rows(frame)
    latest_rows = frame.index[-CONFIG.features.horizon_h :]
    features = feature_columns(frame)
    logger.info(
        "train %s rows, validation %s rows, %s features",
        len(train_rows),
        len(validation_rows),
        len(features),
    )

    baseline = build_report(frame)
    BASELINE_PATH.write_text(baseline.model_dump_json(indent=2) + "\n", encoding="utf-8")
    baseline_rmse = {s.target: s.rmse for s in baseline.scores}
    scores = [
        FamilyScore(**s.model_dump(), family=MODEL_NAME, skill_rmse=0.0) for s in baseline.scores
    ]

    fitted: dict[str, dict[str, Forecaster]] = {}
    failed: dict[str, str] = {}
    for family in families:
        try:
            fitted[family] = train_family(family, frame, train_rows, features, MODEL_TARGETS)
        except Exception as error:
            logger.exception("Family %s failed", family)
            failed[family] = f"{type(error).__name__}: {error}"
            continue
        for name, forecaster in fitted[family].items():
            score = score_forecaster(forecaster, frame, validation_rows)
            scores.append(
                FamilyScore(
                    **score.model_dump(),
                    family=family,
                    skill_rmse=skill(score.rmse, baseline_rmse[name]),
                    fit_seconds=forecaster.fit_seconds,
                )
            )
    if not fitted:
        raise RuntimeError(f"every model family failed: {failed}")

    psi_bins = training_bins(frame.loc[train_rows])
    registry = ModelRegistry(project, feature_view) if register and project is not None else None
    decisions: list[TargetDecision] = []
    SHAP_DIR.mkdir(parents=True, exist_ok=True)

    for target in MODEL_TARGETS:
        candidates = [s for s in scores if s.target == target.name and s.family in fitted]
        best = min(candidates, key=lambda s: s.rmse)
        challenger = fitted[best.family][target.name]

        intervals = interval_cov = interval_width = None
        if target.kind == "regression":
            intervals = IntervalModel(target, features).fit(frame, train_rows)
            lower, upper = intervals.predict(frame.loc[validation_rows])
            stats = coverage(truth(target, frame.loc[validation_rows]), lower, upper)
            interval_cov, interval_width = stats["coverage"], stats["mean_width"]

        champion_model, champion, champion_score = _champion(
            registry, target, frame, validation_rows
        )
        champion_rmse = champion_score.rmse if champion_score else None
        promoted = should_promote(best.rmse, champion_rmse)
        production = challenger if promoted or champion is None else champion

        explanation = explain(production, frame, validation_rows, latest_rows)
        explanation_path = save_explanation(explanation, SHAP_DIR)

        registered_version = None
        if promoted and registry is not None:
            meta = BundleMetadata(
                target=target.name,
                family=best.family,
                features=challenger.features,
                run_id=run_id,
                reason=reason,
                train_start=frame.loc[train_rows, "timestamp"].min().isoformat(),
                train_end=frame.loc[train_rows, "timestamp"].max().isoformat(),
                validation_start=frame.loc[validation_rows, "timestamp"].min().isoformat(),
                validation_end=frame.loc[validation_rows, "timestamp"].max().isoformat(),
                score=TargetScore(**best.model_dump(include=set(TargetScore.model_fields))),
                baseline_rmse=baseline_rmse[target.name],
                skill_rmse=best.skill_rmse,
                interval_coverage=interval_cov,
            )
            extra = tuple(
                p for p in (explanation_path, explanation_path.with_suffix(".png")) if p.exists()
            )
            bundle = write_bundle(
                MODELS_DIR / target.name, challenger, intervals, psi_bins, meta, extra
            )
            registered_version = registry.register(meta, bundle)

        if champion_model is None:
            decision = "registered first version" if registered_version else "no registry (dry run)"
        elif promoted:
            decision = (
                f"promoted: RMSE {best.rmse:.4f} < "
                f"champion v{champion_model.version} {champion_rmse:.4f}"
            )
        else:
            decision = (
                f"champion v{champion_model.version} kept: "
                f"RMSE {champion_rmse:.4f} vs challenger {best.rmse:.4f}"
            )
        logger.info("%s: %s", target.name, decision)
        decisions.append(
            TargetDecision(
                target=target.name,
                best_family=best.family,
                best_rmse=best.rmse,
                baseline_rmse=baseline_rmse[target.name],
                skill_rmse=best.skill_rmse,
                interval_coverage=interval_cov,
                interval_mean_width=interval_width,
                champion_version=None if champion_model is None else int(champion_model.version),
                champion_family=None if champion is None else champion.family,
                champion_rmse=champion_rmse,
                promoted=promoted and registered_version is not None,
                registered_version=registered_version,
                production_family=production.family,
                decision=decision,
            )
        )

    (ARTIFACTS / PSI_FILE).write_text(json.dumps(psi_bins, indent=1) + "\n", encoding="utf-8")
    comparison = ModelComparison(
        generated_at=datetime.now(UTC),
        run_id=run_id,
        reason=reason,
        train=_window(frame, train_rows),
        validation=_window(frame, validation_rows),
        n_features=len(features),
        families=[MODEL_NAME, *fitted],
        failed_families=failed,
        scores=scores,
        decisions=decisions,
    )
    COMPARISON_PATH.write_text(comparison.model_dump_json(indent=1) + "\n", encoding="utf-8")
    SUMMARY_PATH.write_text(summary_markdown(comparison), encoding="utf-8")
    return comparison


def summary_markdown(comparison: ModelComparison) -> str:
    """A short Markdown report (also shown as the GitHub Actions job summary)."""
    v = comparison.validation
    lines = [
        f"## Training run `{comparison.run_id}` (reason: {comparison.reason})",
        "",
        f"Validation window: {v.start:%Y-%m-%d %H:%M} to {v.end:%Y-%m-%d %H:%M} UTC "
        f"({v.rows} hours).",
        "",
        "| Target | Best family | RMSE | Naive RMSE | Skill | P10-P90 coverage | Decision |",
        "|---|---|---|---|---|---|---|",
    ]
    for d in comparison.decisions:
        skill_text = "" if d.skill_rmse is None else f"{d.skill_rmse:+.1%}"
        cov = "" if d.interval_coverage is None else f"{d.interval_coverage:.0%}"
        lines.append(
            f"| {d.target} | {d.best_family} | {d.best_rmse:.3f} | {d.baseline_rmse:.3f} | "
            f"{skill_text} | {cov} | {d.decision} |"
        )
    if comparison.failed_families:
        lines += ["", "**Failed families:** " + ", ".join(comparison.failed_families)]
    lines += ["", "RMSE for wind direction is in degrees; rain is a probability (RMSE = √Brier)."]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description="Train, compare and register forecast models.")
    parser.add_argument(
        "--reason", default="manual", help="why this run started (schedule, drift, manual)"
    )
    parser.add_argument("--features", type=Path, help="local Parquet export instead of Hopsworks")
    parser.add_argument("--families", nargs="+", default=list(CONFIG.training.families))
    parser.add_argument("--no-register", action="store_true", help="compare only, never upload")
    args = parser.parse_args(argv)

    run_id = f"train-{datetime.now(UTC):%Y%m%dT%H%MZ}"
    configure_logging(run_id)
    logger.info("Training run %s started (reason: %s)", run_id, args.reason)
    register = not args.no_register
    if register and args.features is not None:
        parser.error("--features is for offline runs; add --no-register")
    comparison = run(args.features, args.families, args.reason, register, run_id)
    promoted = [d.target for d in comparison.decisions if d.promoted]
    logger.info("Done. Promoted: %s. Summary: %s", promoted or "none", SUMMARY_PATH)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
