"""Hopsworks reads for the agents: newest features, registered models, past runs."""

from __future__ import annotations

import logging
import time
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pandas as pd

from src.agents.alert import PastAlert
from src.agents.forecast import LoadedModel
from src.agents.state import AgentState, Report
from src.agents.templates import alert_facts
from src.config import CONFIG
from src.ingestion import feature_store
from src.logging.writers import state_from_row
from src.training.data import prepare
from src.training.registry import ModelRegistry, load_bundle, load_psi_bins

logger = logging.getLogger(__name__)


def _naive_utc(moment: datetime) -> datetime:
    return moment.astimezone(UTC).replace(tzinfo=None)


def newest_features(fs: Any, now: datetime, wait: bool = True) -> pd.DataFrame:
    """Feature rows for the forecast window, waiting briefly for the current hour.

    Ingestion inserts without waiting for Hopsworks to finish writing, so right after it the
    newest hour may not be readable yet. Poll for up to ``fresh_data_wait_s``; after that,
    forecast from the newest hour available (the forecast states which hour it used).
    """
    cfg = CONFIG.agents
    group = feature_store.features_group(fs)
    start = now - timedelta(hours=cfg.forecast_lookback_h)
    expected = now.replace(minute=0, second=0, microsecond=0)
    deadline = time.monotonic() + (cfg.fresh_data_wait_s if wait else 0)
    while True:
        frame = prepare(feature_store.read_since(group, start))
        newest = frame["timestamp"].max() if not frame.empty else None
        if newest is not None and newest >= pd.Timestamp(expected):
            return frame
        if time.monotonic() >= deadline:
            if frame.empty:
                raise RuntimeError(f"no feature rows since {start:%Y-%m-%d %H:%M} UTC")
            logger.warning("Newest feature hour is %s (expected %s); using it", newest, expected)
            return frame
        logger.info("Waiting for features of %s (newest so far %s)", expected, newest)
        time.sleep(cfg.fresh_data_poll_s)


class RegistryModels:
    """Loads each target's latest registered version once per run (cached for the Drift Agent)."""

    def __init__(self, project: Any) -> None:
        self.registry = ModelRegistry(project)
        self._loaded: dict[str, LoadedModel | None] = {}

    def __call__(self, target: str) -> LoadedModel | None:
        if target not in self._loaded:
            self._loaded[target] = self._load(target)
        return self._loaded[target]

    def _load(self, target: str) -> LoadedModel | None:
        model = self.registry.latest(target)
        if model is None:
            return None
        directory = self.registry.download_dir(model)
        forecaster, intervals, meta = load_bundle(directory)
        return LoadedModel(
            forecaster, intervals, int(model.version), meta, load_psi_bins(directory)
        )


def _optional_group(fs: Any, name: str) -> Any | None:
    """A feature group, or None if it has not been created yet (before its first write)."""
    try:
        return fs.get_feature_group(name, CONFIG.feature_store.group_version)
    except Exception as error:  # noqa: BLE001 - Hopsworks raises when the group does not exist
        logger.info("No %s group yet (%s)", name, type(error).__name__)
        return None


def features_between(fs: Any, start: datetime, end: datetime) -> pd.DataFrame:
    """Feature rows with ``start <= timestamp < end`` (UTC)."""
    group = feature_store.features_group(fs)
    frame = group.filter(
        (group.timestamp >= _naive_utc(start)) & (group.timestamp < _naive_utc(end))
    ).read()
    logger.info(
        "Read %s feature rows for %s to %s",
        len(frame),
        f"{start:%Y-%m-%d %H:%M}",
        f"{end:%Y-%m-%d %H:%M}",
    )
    return frame


def ledger_since(fs: Any, since: datetime) -> pd.DataFrame:
    """Forecast ledger rows issued at or after ``since`` (empty before the first run)."""
    group = _optional_group(fs, CONFIG.feature_store.ledger_group)
    if group is None:
        return pd.DataFrame()
    frame = group.filter(group.issued_at >= _naive_utc(since)).read()
    # Oldest first, so "keep the last copy" keeps the newest forecast of each target hour.
    return frame.sort_values("issued_at", kind="stable") if not frame.empty else frame


def last_retrain(fs: Any, now: datetime) -> datetime | None:
    """When drift last triggered retraining, within the cooldown window (None otherwise)."""
    group = _optional_group(fs, CONFIG.feature_store.drift_log_group)
    if group is None:
        return None
    since = now - timedelta(hours=CONFIG.drift.retrain_cooldown_h)
    frame = group.filter(group.detected_at >= _naive_utc(since)).read()
    if frame.empty:
        return None
    triggered = frame.loc[frame["action_taken"] == "retrain_triggered", "detected_at"]
    return None if triggered.empty else pd.to_datetime(triggered, utc=True).max().to_pydatetime()


def recent_states(fs: Any, now: datetime) -> list[AgentState]:
    """Agent states of the runs in the last ``alert_history_h`` hours, oldest first."""
    group = _optional_group(fs, CONFIG.feature_store.runs_group)
    if group is None:
        return []
    since = now - timedelta(hours=CONFIG.agents.alert_history_h)
    frame = group.filter(group.issued_at >= _naive_utc(since)).read()
    if frame.empty:
        return []
    frame = frame.sort_values("issued_at")
    return [state_from_row(text) for text in frame["state_json"]]


def alert_history(states: list[AgentState]) -> dict[str, PastAlert]:
    """The last published alert of each hazard, with the newest wording of that hazard."""
    history: dict[str, PastAlert] = {}
    for state in states:
        for alert in state.alerts:
            wording = {
                "messages": alert.messages,
                "wording_source": alert.wording_source,
                "wording_facts": alert_facts(alert) if alert.messages is not None else None,
            }
            if alert.published:
                history[alert.hazard] = PastAlert(
                    severity=alert.severity,
                    issued_at=state.issued_at,
                    first_issued_at=alert.first_issued_at or state.issued_at,
                    **wording,
                )
            elif alert.hazard in history and alert.messages is not None:
                history[alert.hazard] = replace(history[alert.hazard], **wording)
    return history


def last_report(states: list[AgentState]) -> tuple[Report, datetime] | None:
    """The newest report and when it was issued."""
    for state in reversed(states):
        if state.report is not None:
            return state.report, state.issued_at
    return None
