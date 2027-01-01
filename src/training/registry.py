"""Hopsworks Model Registry: model bundles, champion lookup, the promotion rule and uploads.

Each target has one registry model, ``<prefix><target>`` (e.g. ``aerix_aqi``). A new version
is created only when a challenger beats the current production version (the latest one) on
the *same* validation window, so the latest version is always the production model.

A version can exist without its files if the upload broke half-way (1 Jan 2027: Hopsworks closed
the connection during ``model.save``). ``register`` deletes such a version, and readers skip
any version whose files cannot be downloaded, so one broken upload never stops the forecasts.
"""

from __future__ import annotations

import json
import logging
import shutil
import tempfile
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from pydantic import BaseModel

from src.config import CONFIG
from src.training.evaluate import TargetScore
from src.training.intervals import INTERVAL_FILE, IntervalModel
from src.training.models import Forecaster
from src.training.psi import PSI_FILE

logger = logging.getLogger(__name__)
METADATA_FILE = "metadata.json"


class BundleMetadata(BaseModel):
    """``metadata.json`` stored next to each registered model."""

    target: str
    family: str
    features: list[str]
    run_id: str
    reason: str
    train_start: str
    train_end: str
    validation_start: str
    validation_end: str
    score: TargetScore
    baseline_rmse: float
    skill_rmse: float | None
    interval_coverage: float | None


def model_name(target: str) -> str:
    """Registry name for a target."""
    return f"{CONFIG.training.registry_prefix}{target}"


def should_promote(
    challenger_rmse: float,
    champion_rmse: float | None,
    min_improvement: float = CONFIG.training.promotion_min_improvement,
) -> bool:
    """True if there is no usable champion, or the challenger's RMSE is clearly lower."""
    if champion_rmse is None or not np.isfinite(champion_rmse):
        return True
    return challenger_rmse < champion_rmse * (1 - min_improvement)


def skill(rmse: float, baseline_rmse: float) -> float | None:
    """Skill vs the naive baseline: 1 - RMSE / baseline RMSE (higher is better, 0 = same)."""
    return None if baseline_rmse <= 0 else 1 - rmse / baseline_rmse


def registry_metrics(meta: BundleMetadata) -> dict[str, float]:
    """Numeric metrics shown in the registry. ``validation_mae`` feeds model-drift checks."""
    metrics = {
        "rmse": meta.score.rmse,
        "mae": meta.score.mae,
        "validation_mae": meta.score.mae,
        "baseline_rmse": meta.baseline_rmse,
    }
    if meta.score.r2 is not None:
        metrics["r2"] = meta.score.r2
    if meta.skill_rmse is not None:
        metrics["skill_rmse"] = meta.skill_rmse
    if meta.interval_coverage is not None:
        metrics["interval_coverage"] = meta.interval_coverage
    return {k: round(float(v), 6) for k, v in metrics.items()}


def write_bundle(
    directory: Path,
    forecaster: Forecaster,
    intervals: IntervalModel | None,
    psi_bins: dict[str, list[float]],
    meta: BundleMetadata,
    extra_files: tuple[Path, ...] = (),
) -> Path:
    """Write everything a registered version needs into an empty ``directory``."""
    if directory.exists():
        shutil.rmtree(directory)
    forecaster.save(directory)
    if intervals is not None:
        joblib.dump(intervals, directory / INTERVAL_FILE, compress=3)
    (directory / PSI_FILE).write_text(json.dumps(psi_bins, indent=1) + "\n", encoding="utf-8")
    (directory / METADATA_FILE).write_text(meta.model_dump_json(indent=1) + "\n", encoding="utf-8")
    for path in extra_files:
        shutil.copy(path, directory / path.name)
    return directory


def load_psi_bins(directory: Path) -> dict[str, list[float]]:
    """The training-time PSI bin edges saved in a bundle ({} if the file is missing)."""
    path = Path(directory) / PSI_FILE
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def load_bundle(directory: Path) -> tuple[Forecaster, IntervalModel | None, dict[str, Any]]:
    """Read a bundle written by :func:`write_bundle` (or downloaded from the registry)."""
    directory = Path(directory)
    intervals_path = directory / INTERVAL_FILE
    intervals = joblib.load(intervals_path) if intervals_path.exists() else None
    meta_path = directory / METADATA_FILE
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    return Forecaster.load(directory), intervals, meta


class ModelRegistry:
    """Thin wrapper over the Hopsworks model registry for this project's models."""

    def __init__(self, project: Any, feature_view: Any | None = None) -> None:
        self.registry = project.get_model_registry()
        self.feature_view = feature_view

    def versions(self, target: str) -> list[Any]:
        """Every registered version of a target's model, newest first ([] if never registered)."""
        try:
            versions = self.registry.get_models(model_name(target))
        except Exception as error:  # Hopsworks raises when the name does not exist yet
            logger.info("No registered model %s yet (%s)", model_name(target), type(error).__name__)
            return []
        return sorted(versions or [], key=lambda m: m.version, reverse=True)

    def latest(self, target: str) -> Any | None:
        """The production (latest) version of a target's model, or None if never registered."""
        versions = self.versions(target)
        return versions[0] if versions else None

    def newest_usable(self, target: str) -> tuple[Any, Path] | None:
        """The newest version whose files download, with its local directory.

        A version whose download fails (e.g. a half-saved upload) is skipped with a warning and
        the previous one is tried, so the forecast keeps running on the last working model.
        """
        for model in self.versions(target):
            try:
                return model, self.download_dir(model)
            except Exception as error:  # noqa: BLE001 - any failure: try the previous version
                logger.warning(
                    "Skipping %s v%s: its files could not be downloaded (%s)",
                    model_name(target),
                    model.version,
                    str(error).splitlines()[0][:200] if str(error) else type(error).__name__,
                )
        return None

    def download_dir(self, model: Any) -> Path:
        """Download a registered version's bundle into a new temporary directory."""
        target_dir = tempfile.mkdtemp(prefix="aerix-model-")
        try:
            return Path(model.download(local_path=target_dir))
        except Exception:
            shutil.rmtree(target_dir, ignore_errors=True)
            raise

    def download(self, model: Any) -> tuple[Forecaster, IntervalModel | None, dict[str, Any]]:
        """Download a registered version and load its bundle."""
        return load_bundle(self.download_dir(model))

    def register(self, meta: BundleMetadata, directory: Path) -> int:
        """Upload ``directory`` as a new version; returns the version number."""
        description = (
            f"{meta.family} 24h-ahead forecast of {meta.target}. Validation "
            f"{meta.validation_start[:10]} to {meta.validation_end[:10]}: "
            f"RMSE {meta.score.rmse:.3f}, MAE {meta.score.mae:.3f}, "
            f"skill vs naive {'n/a' if meta.skill_rmse is None else f'{meta.skill_rmse:+.1%}'}."
        )
        before = {m.version for m in self.versions(meta.target)}
        model = self.registry.python.create_model(
            name=model_name(meta.target),
            metrics=registry_metrics(meta),
            description=description,
            feature_view=self.feature_view,
        )
        try:
            model.save(str(directory))
        except Exception:
            self._remove_new_versions(meta.target, before)
            raise
        logger.info("Registered %s version %s", model_name(meta.target), model.version)
        return int(model.version)

    def _remove_new_versions(self, target: str, before: set[int]) -> None:
        """Delete versions created by a failed upload, so a version without files never serves."""
        for model in self.versions(target):
            if model.version in before:
                continue
            try:
                model.delete()
                logger.warning(
                    "Deleted %s v%s: its upload failed", model_name(target), model.version
                )
            except Exception as error:  # noqa: BLE001 - readers skip it anyway (newest_usable)
                logger.warning(
                    "Could not delete half-saved %s v%s (%s)",
                    model_name(target),
                    model.version,
                    type(error).__name__,
                )
