"""JSON logging with a shared ``run_id`` (spec §14: structured logs linking one hour's jobs)."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime


def hourly_run_id(hour: datetime) -> str:
    """The run_id shared by every job working on one UTC hour, e.g. ``20261213T0400Z``."""
    return hour.astimezone(UTC).strftime("%Y%m%dT%H00Z")


class JsonFormatter(logging.Formatter):
    """One JSON object per line: time, level, logger, run_id, message (+ exception)."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="seconds"),
            "level": record.levelname,
            "logger": record.name,
            "run_id": getattr(record, "run_id", None),
            "msg": record.getMessage(),
        }
        if record.exc_info:
            entry["exc"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


class _RunIdFilter(logging.Filter):
    def __init__(self, run_id: str) -> None:
        super().__init__()
        self.run_id = run_id

    def filter(self, record: logging.LogRecord) -> bool:
        record.run_id = self.run_id
        return True


def configure_logging(run_id: str, level: int = logging.INFO) -> None:
    """Send all log records to stderr as JSON lines tagged with ``run_id``."""
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    handler.addFilter(_RunIdFilter(run_id))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
