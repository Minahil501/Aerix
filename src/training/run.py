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

An hour-of-day climatology is scored next to the naive baseline as a second, fairer reference
(it is never registered). ``--no-register`` runs write to ``artifacts/offline/`` so a local
experiment never overwrites the committed results.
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
    MODEL_NAME,
    Window,
    add_target_imputed,
    build_report,
)
from src.training.data import chronological_split, load_features, prepare
from src.training.evaluate import TargetScore, score_target
from src.training.explain import explain, save_explanation
from src.training.intervals import IntervalModel, coverage
from src.training.models import ClimatologyForecaster, Forecaster, train_family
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
OFFLINE_DIR = ARTIFACTS / "offline"  # --no-register runs (gitignored)
# File and folder names inside the output directory.
COMPARISON_FILE = "model_comparison.json"
SUMMARY_FILE = "training_summary.md"
BASELINE_FILE = "baseline_metrics.json"
SHAP_DIR = "shap"
MODELS_DIR = "models"
CLIMATOLOGY = ClimatologyForecaster.family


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
    climatology_rmse: float | None = None
    skill_vs_climatology: float | None = None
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
    """The production model and its score on today's validation rows (None if unusable).

    The production model is the newest version whose files download; a version left without
    files by a broken upload is skipped (see ``registry.newest_usable``).
    """
    if registry is None:
        return None, None, None
    for model in registry.versions(target.name):
        try:
            forecaster, _, _ = registry.download(model)
        except Exception as error:  # noqa: BLE001 - a half-saved version: try the previous one
            logger.warning(
                "Skipping %s v%s: its files could not be downloaded (%s)",
                model.name,
                model.version,
                type(error).__name__,
            )
            continue
        try:
            return model, forecaster, score_forecaster(forecaster, frame, rows)
        except Exception:
            logger.exception(
                "Could not evaluate %s v%s; treating as no champion", model.name, model.version
            )
            return model, None, None
    return None, None, None


# --- pipeline --------------------------------------------------------------------------------


def run(
    features_path: Path | None,
    families: list[str],
    reason: str,
    register: bool,
    run_id: str,
    output_dir: Path = ARTIFACTS,
) -> ModelComparison:
    """Train, compare, promote and explain. Returns the comparison, also written to
    ``output_dir``."""
    output_dir.mkdir(parents=True, exist_ok=True)
    shap_dir, models_dir = output_dir / SHAP_DIR, output_dir / MODELS_DIR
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
    (output_dir / BASELINE_FILE).write_text(
        baseline.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    baseline_rmse = {s.target: s.rmse for s in baseline.scores}
    scores = [
        FamilyScore(**s.model_dump(), family=MODEL_NAME, skill_rmse=0.0) for s in baseline.scores
    ]
    climatology_rmse: dict[str, float] = {}
    for target in MODEL_TARGETS:
        reference = ClimatologyForecaster(target, []).fit(frame, train_rows)
        score = score_forecaster(reference, frame, validation_rows)
        climatology_rmse[target.name] = score.rmse
        scores.append(
            FamilyScore(
                **score.model_dump(),
                family=CLIMATOLOGY,
                skill_rmse=skill(score.rmse, baseline_rmse[target.name]),
            )
        )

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
    shap_dir.mkdir(parents=True, exist_ok=True)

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
        explanation_path = save_explanation(explanation, shap_dir)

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
                models_dir / target.name, challenger, intervals, psi_bins, meta, extra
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
                climatology_rmse=climatology_rmse[target.name],
                skill_vs_climatology=skill(best.rmse, climatology_rmse[target.name]),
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

    (output_dir / PSI_FILE).write_text(json.dumps(psi_bins, indent=1) + "\n", encoding="utf-8")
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
    (output_dir / COMPARISON_FILE).write_text(
        comparison.model_dump_json(indent=1) + "\n", encoding="utf-8"
    )
    (output_dir / SUMMARY_FILE).write_text(summary_markdown(comparison), encoding="utf-8")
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
        "| Target | Best family | RMSE | Naive RMSE | Skill vs naive | Climatology RMSE "
        "| Skill vs climatology | P10-P90 coverage | Decision |",
        "|---|---|---|---|---|---|---|---|---|",
    ]

    def pct(value: float | None, fmt: str = "+.1%") -> str:
        return "" if value is None else format(value, fmt)

    for d in comparison.decisions:
        clim = "" if d.climatology_rmse is None else f"{d.climatology_rmse:.3f}"
        lines.append(
            f"| {d.target} | {d.best_family} | {d.best_rmse:.3f} | {d.baseline_rmse:.3f} | "
            f"{pct(d.skill_rmse)} | {clim} | {pct(d.skill_vs_climatology)} | "
            f"{pct(d.interval_coverage, '.0%')} | {d.decision} |"
        )
    if comparison.failed_families:
        lines += ["", "**Failed families:** " + ", ".join(comparison.failed_families)]
    lines += [
        "",
        "Naive = the value 24 hours earlier; climatology = the training average for that hour"
        " of day. RMSE for wind direction is in degrees; rain is a probability (RMSE = √Brier).",
    ]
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
    output_dir = ARTIFACTS if register else OFFLINE_DIR
    comparison = run(args.features, args.families, args.reason, register, run_id, output_dir)
    promoted = [d.target for d in comparison.decisions if d.promoted]
    logger.info("Done. Promoted: %s. Summary: %s", promoted or "none", output_dir / SUMMARY_FILE)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
