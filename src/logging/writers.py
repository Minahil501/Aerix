"""Batch writers for the agent layer's feature groups (spec §4).

Rows are collected in memory during a run and inserted once at the end, one insert per
group, every row carrying the run's ``run_id``:

* ``forecast_ledger``: every forecast value issued (PK run_id, metric, target_time).
* ``agent_call_log``: every LLM attempt, including failures (PK call_id).
* ``drift_log``: drift events (PK event_id), one row per check over its threshold.
* ``agent_runs``: the full agent state of each run (PK run_id), which is also where past
  alerts and reports are read back from.

Inserts only send the rows. Copying them to the offline store (Hopsworks' materialization
job) runs hourly on Hopsworks' scheduler, because starting the job on every insert took ~10
minutes each on the free cluster and pushed the hourly run past its time limit.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import pandas as pd
from pydantic import BaseModel

from src.agents.drift import DriftEvent
from src.agents.llm import CallRecord
from src.agents.state import AgentState
from src.config import CONFIG

logger = logging.getLogger(__name__)

_NO_STATS = {"enabled": False}


class LedgerRow(BaseModel):
    """One forecast value. ``model_version`` 0 means not from our registry (gust forecast)."""

    run_id: str
    metric: str
    target_time: datetime
    issued_at: datetime
    value: float
    lower: float | None
    upper: float | None
    model_name: str
    model_version: int


class AgentRunRow(BaseModel):
    """The whole state of one run; nested parts are JSON text."""

    run_id: str
    issued_at: datetime
    snapshot_time: datetime | None
    n_alerts: int
    n_published_alerts: int
    n_errors: int
    report_written: bool
    state_json: str


@dataclass(frozen=True)
class GroupSpec:
    name: str
    primary_key: tuple[str, ...]
    event_time: str
    description: str


def group_specs() -> dict[str, GroupSpec]:
    cfg = CONFIG.feature_store
    return {
        "ledger": GroupSpec(
            cfg.ledger_group,
            ("run_id", "metric", "target_time"),
            "issued_at",
            "Every 24h-ahead forecast value issued by the Forecast Agent (P10/P90 band if any).",
        ),
        "calls": GroupSpec(
            cfg.call_log_group,
            ("call_id",),
            "created_at",
            "Every LLM attempt (status ok/failed/rejected/fallback); failures = status != ok.",
        ),
        "drift": GroupSpec(
            cfg.drift_log_group,
            ("event_id",),
            "detected_at",
            "Data drift (PSI) and model drift (MAE ratio) events and the action taken.",
        ),
        "runs": GroupSpec(
            cfg.runs_group,
            ("run_id",),
            "issued_at",
            "The agent state of each hourly run: forecast, alerts, report, actions, errors.",
        ),
    }


def feature_group(fs: Any, spec: GroupSpec) -> Any:
    """Get or create an offline feature group for agent logs."""
    return fs.get_or_create_feature_group(
        name=spec.name,
        version=CONFIG.feature_store.group_version,
        primary_key=list(spec.primary_key),
        event_time=spec.event_time,
        description=spec.description,
        online_enabled=False,
        statistics_config=_NO_STATS,
    )


def to_frame(rows: list[BaseModel]) -> pd.DataFrame:
    """Rows as a DataFrame with UTC timestamps (float columns keep None as NaN)."""
    frame = pd.DataFrame([r.model_dump() for r in rows])
    for column in frame.columns:
        if frame[column].map(lambda v: isinstance(v, datetime)).any():
            frame[column] = pd.to_datetime(frame[column], utc=True)
    return frame


# --- rows from a finished run ------------------------------------------------------------


def ledger_rows(state: AgentState) -> list[LedgerRow]:
    """One row per forecast series and hour."""
    return [
        LedgerRow(
            run_id=state.run_id,
            metric=series.metric,
            target_time=point.target_time,
            issued_at=state.issued_at,
            value=point.value,
            lower=point.lower,
            upper=point.upper,
            model_name=series.model_name,
            model_version=series.model_version or 0,
        )
        for series in state.forecast.values()
        for point in series.points
    ]


def run_row(state: AgentState) -> AgentRunRow:
    return AgentRunRow(
        run_id=state.run_id,
        issued_at=state.issued_at,
        snapshot_time=state.snapshot_time,
        n_alerts=len(state.alerts),
        n_published_alerts=len(state.published_alerts),
        n_errors=len(state.errors),
        report_written=state.report is not None,
        state_json=state.model_dump_json(),
    )


def ensure_materialization_schedule(group: Any, cron: str) -> bool:
    """Make Hopsworks materialize ``group`` on ``cron``. False if that could not be set up."""
    try:
        job = group.materialization_job
        current = job.job_schedule
        if current is None or current.cron_expression != cron or not current.enabled:
            job.schedule(cron_expression=cron, start_time=datetime.now(UTC))
            logger.info("Scheduled the materialization of %s: %s", group.name, cron)
        return True
    except Exception as error:  # noqa: BLE001 - fall back to materializing with the insert
        logger.warning("Could not schedule the materialization of %s (%s)", group.name, error)
        return False


def write_run(
    fs: Any,
    state: AgentState,
    calls: list[CallRecord],
    drift_events: list[DriftEvent] | None = None,
) -> dict[str, int]:
    """Insert everything a run produced, one insert per group. Returns rows per group.

    The run state goes first: it is what the API and the next run read back.
    """
    specs = group_specs()
    cron = CONFIG.feature_store.log_materialization_cron
    batches: dict[str, list[BaseModel]] = {
        "runs": [run_row(state)],
        "ledger": list(ledger_rows(state)),
        "calls": list(calls),
        "drift": list(drift_events or []),
    }
    written = {}
    for key, rows in batches.items():
        if not rows:
            continue
        group = feature_group(fs, specs[key])
        scheduled = ensure_materialization_schedule(group, cron)
        options = {"wait_for_job": False, "start_offline_materialization": not scheduled}
        started = time.perf_counter()
        group.insert(to_frame(rows), write_options=options)
        written[specs[key].name] = len(rows)
        logger.info(
            "Inserted %s rows into %s in %.1fs",
            len(rows),
            specs[key].name,
            time.perf_counter() - started,
        )
    return written


def state_from_row(state_json: str) -> AgentState:
    """Parse an ``agent_runs.state_json`` value."""
    return AgentState.model_validate(json.loads(state_json))
