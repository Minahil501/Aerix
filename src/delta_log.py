"""Keep Hopsworks' Delta transaction logs cheap to read.

Our feature groups are Delta tables written from the client with delta-rs. Every insert adds a
log file, and reading the log goes over a slow link to HopsFS. Two things made each insert
slower every hour (25 Dec, decisions.md: one appended row took 652 s):

* After each write, hsfs reads the table's *whole* commit history to find the oldest commit
  (``DeltaEngine._get_last_commit_metadata`` calls ``history()`` with no limit).
  :func:`limit_commit_history` makes it read only the newest commits. The oldest-commit time it
  reports then means "oldest of the recent commits"; this project never time-travels.
* Opening a table reads every log file since the last checkpoint. :func:`bound_log` sets a
  checkpoint every 10 commits and a 1-day log retention, so delta-rs writes checkpoints and
  deletes expired log files by itself, and creates a checkpoint right away.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)

# Commits read after each write. Only the newest data commit matters to hsfs.
HISTORY_LIMIT = 10
LOG_PROPERTIES = {
    "delta.checkpointInterval": "10",
    "delta.logRetentionDuration": "interval 1 days",
}

_DATA_OPERATIONS = ("MERGE", "WRITE")


def limit_commit_history(limit: int = HISTORY_LIMIT) -> bool:
    """Make hsfs read only the newest ``limit`` commits after a delta-rs write.

    Returns False (and changes nothing) if this hsfs version has no such method, so an hsfs
    upgrade can never break a run; the write is then only slower.
    """
    try:
        from hsfs.core.delta_engine import DeltaEngine
    except ImportError:
        return False
    original = getattr(DeltaEngine, "_get_last_commit_metadata", None)
    if original is None or getattr(original, "_aerix_limited", False):
        return original is not None

    def limited(spark_context: Any, base_path: str, storage_options: dict | None = None) -> Any:
        if spark_context is not None:  # Spark reads the log its own way
            return original(spark_context, base_path, storage_options=storage_options)
        from deltalake import DeltaTable

        table = DeltaTable(base_path, storage_options=storage_options or {})
        commits = [c for c in table.history(limit=limit) if c.get("operation") in _DATA_OPERATIONS]
        if not commits:
            return None
        oldest = min(commits, key=lambda c: c["version"])
        newest = max(commits, key=lambda c: c["version"])
        return DeltaEngine._get_delta_feature_group_commit(newest, oldest)

    limited._aerix_limited = True  # type: ignore[attr-defined]
    DeltaEngine._get_last_commit_metadata = staticmethod(limited)
    logger.debug("hsfs reads the newest %s Delta commits after a write", limit)
    return True


def bound_log(group: Any) -> None:
    """Set checkpoint and log-retention properties on ``group``'s Delta table, then checkpoint.

    Runs on Linux only (delta-rs comes from ``hops-deltalake``). Old log files are deleted by
    ``cleanup_metadata`` once they are past the retention and covered by a checkpoint.
    """
    from deltalake import DeltaTable
    from hsfs.core.delta_engine import DeltaEngine

    engine = DeltaEngine(
        feature_store_id=group.feature_store_id,
        feature_store_name=group.feature_store_name,
        feature_group=group,
        spark_context=None,
        spark_session=None,
    )
    table = DeltaTable(
        engine._get_delta_rs_location(), storage_options=engine._get_delta_rs_storage_options()
    )
    current = table.metadata().configuration
    if any(current.get(k) != v for k, v in LOG_PROPERTIES.items()):
        table.alter.set_table_properties(LOG_PROPERTIES)
    table.create_checkpoint()
    table.cleanup_metadata()
