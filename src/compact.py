"""Daily maintenance of the feature store's Delta tables: a short log, then compaction.

Every insert adds files to a Delta table, and every read or merge opens all of them. After a
week of hourly runs the agents' upsert merges took ~13 minutes per insert and the ingest job's
merges kept growing (25 Dec, decisions.md). Compaction rewrites the small files into a few
large ones, and vacuum deletes the files no version newer than the retention window uses.

First each table's transaction log is bounded (:func:`src.delta_log.bound_log`): a
checkpoint, and properties so delta-rs keeps checkpointing and deleting expired log files.

Runs daily in ``maintain.yml`` (its own job, so a slow first pass never delays training):
``python -m src.compact``. A group that fails is logged
and skipped, so one table never blocks the others or the training run.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from src.config import CONFIG
from src.delta_log import bound_log
from src.hopsworks_client import login
from src.logging.setup import configure_logging, hourly_run_id

logger = logging.getLogger(__name__)


def group_names() -> list[str]:
    """Every feature group the pipeline writes."""
    cfg = CONFIG.feature_store
    return [
        cfg.raw_group,
        cfg.features_group,
        cfg.ledger_group,
        cfg.call_log_group,
        cfg.drift_log_group,
        cfg.runs_group,
    ]


def compact(fs: Any, names: list[str], bound: Callable[[Any], None] = bound_log) -> dict[str, str]:
    """Bound the log, optimize and vacuum each group. Returns a short outcome per group."""
    outcome: dict[str, str] = {}
    for name in names:
        started = time.perf_counter()
        try:
            group = fs.get_feature_group(name, version=CONFIG.feature_store.group_version)
            if group is None:
                outcome[name] = "not found"
                continue
            bound(group)
            metrics = group.delta_optimize() or {}
            group.delta_vacuum()
            removed = metrics.get("numFilesRemoved", "?")
            added = metrics.get("numFilesAdded", "?")
            outcome[name] = f"{removed} files -> {added} in {time.perf_counter() - started:.0f}s"
        except Exception as error:  # noqa: BLE001 - one failing table must not stop the rest
            outcome[name] = f"failed: {error}"
            logger.warning("Could not compact %s: %s", name, error)
            continue
        logger.info("Compacted %s: %s", name, outcome[name])
    return outcome


def main() -> int:
    configure_logging(f"compact-{hourly_run_id(datetime.now(UTC))}")
    project = login()
    outcome = compact(project.get_feature_store(), group_names())
    failed = [n for n, o in outcome.items() if o.startswith("failed")]
    return 1 if failed and len(failed) == len(outcome) else 0


if __name__ == "__main__":
    raise SystemExit(main())
