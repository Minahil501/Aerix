"""Hourly agent run (``python -m src.agents.run``), after ingestion.

1. Read the last day's agent runs (past alerts for the publishing cadence, last report).
2. Run the graph: Forecast -> Alert -> (Report) -> Drift (which may start retraining).
3. Write ``artifacts/latest.json`` (forecast, active alerts, newest report) for the API and
   dashboard, and ``artifacts/agents_summary.md`` for the GitHub Actions job summary.
4. Insert the ledger, LLM call log and run state into Hopsworks, one insert per group.

``--dry-run`` reads from Hopsworks and calls the LLM but writes nothing to Hopsworks and never
starts retraining or opens issues (works on Windows, where Hopsworks writes do not).
"""

from __future__ import annotations

import argparse
import logging
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from src import hopsworks_client
from src.agents.drift import DriftContext, github_from_env
from src.agents.graph import AgentContext, run_graph
from src.agents.llm import CallRecord, GroqClient, LlmContext
from src.agents.state import AgentState, Alert, MetricForecast, Report
from src.agents.store import (
    RegistryModels,
    alert_history,
    features_between,
    last_report,
    last_retrain,
    ledger_since,
    newest_features,
    recent_states,
)
from src.agents.templates import fmt_time, fmt_value
from src.ingestion.fetchers import fetch_openmeteo_gust_forecast
from src.logging.setup import configure_logging, hourly_run_id
from src.logging.writers import write_run

logger = logging.getLogger(__name__)

ARTIFACTS = Path("artifacts")
LATEST_PATH = ARTIFACTS / "latest.json"
SUMMARY_PATH = ARTIFACTS / "agents_summary.md"


class LatestSnapshot(BaseModel):
    """Contents of ``latest.json``: what the dashboard shows when Hopsworks is unavailable."""

    generated_at: datetime
    run_id: str
    issued_at: datetime
    snapshot_time: datetime | None
    current: dict[str, float | None]
    forecast: dict[str, MetricForecast]
    alerts: list[Alert]
    report: Report | None
    report_issued_at: datetime | None
    model_versions: dict[str, str]
    drift_scores: dict[str, float]
    errors: list[str]


def snapshot_of(state: AgentState, previous: tuple[Report, datetime] | None) -> LatestSnapshot:
    """``latest.json`` for this run; the newest report may come from an earlier run."""
    report, report_time = (
        (state.report, state.issued_at) if state.report else (previous or (None, None))
    )
    return LatestSnapshot(
        generated_at=datetime.now(UTC),
        run_id=state.run_id,
        issued_at=state.issued_at,
        snapshot_time=state.snapshot_time,
        current=state.features_snapshot,
        forecast=state.forecast,
        alerts=state.alerts,
        report=report,
        report_issued_at=report_time,
        model_versions=state.model_versions,
        drift_scores=state.drift_scores,
        errors=state.errors,
    )


def summary_markdown(state: AgentState, calls: list[CallRecord]) -> str:
    """Job summary: alerts, report, LLM call outcomes, errors."""
    lines = [f"## Agent run `{state.run_id}`", ""]
    if state.alerts:
        lines += ["| Hazard | Level | Peak | Status | Wording |", "|---|---|---|---|---|"]
        for a in state.alerts:
            peak = f"{fmt_value(a.peak_value, a.unit)} at {fmt_time(a.peak_time)}"
            lines.append(
                f"| {a.hazard} | {a.label} | {peak} | {a.status} | {a.wording_source or ''} |"
            )
    else:
        lines.append("No hazards in the next 24 hours.")
    if state.report is not None:
        lines += ["", f"### {state.report.headline}", "", state.report.body]
        lines += ["", f"_Report: {state.report.reason}; wording: {state.report.source}_"]
    counts = Counter(c.status for c in calls)
    lines += ["", "LLM calls: " + (", ".join(f"{k} {v}" for k, v in counts.items()) or "none")]
    drift = [a.removeprefix("drift: ") for a in state.actions if a.startswith("drift")]
    if drift:
        lines += ["", "**Drift:**", *[f"- {a}" for a in drift]]
    if state.errors:
        lines += ["", "**Errors:**", *[f"- {e}" for e in state.errors]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    """Run the agents once. Exit code 1 if no forecast could be made or writing failed."""
    parser = argparse.ArgumentParser(description="Run the hourly agent graph.")
    parser.add_argument("--dry-run", action="store_true", help="do not write to Hopsworks")
    parser.add_argument("--no-wait", action="store_true", help="do not wait for new features")
    args = parser.parse_args(argv)

    now = datetime.now(UTC)
    run_id = hourly_run_id(now)
    configure_logging(run_id)
    logger.info("Agent run %s started%s", run_id, " (dry run)" if args.dry_run else "")

    project = hopsworks_client.login()
    fs = project.get_feature_store()
    states = recent_states(fs, now)
    drift = DriftContext(
        run_id=run_id,
        now=now,
        load_features=lambda start, end: features_between(fs, start, end),
        load_ledger=lambda since: ledger_since(fs, since),
        last_retrain=lambda: last_retrain(fs, now),
        # A dry run must not start training or open issues.
        notifier=None if args.dry_run else github_from_env(),
    )
    ctx = AgentContext(
        run_id=run_id,
        now=now,
        load_features=lambda: newest_features(fs, now, wait=not args.no_wait),
        load_model=RegistryModels(project),
        load_gusts=fetch_openmeteo_gust_forecast,
        llm=LlmContext(run_id=run_id, client=GroqClient()),
        history=alert_history(states),
        drift=drift,
    )
    state = run_graph(ctx)

    ARTIFACTS.mkdir(exist_ok=True)
    latest = snapshot_of(state, last_report(states))
    LATEST_PATH.write_text(latest.model_dump_json(indent=1) + "\n", encoding="utf-8")
    SUMMARY_PATH.write_text(summary_markdown(state, ctx.llm.log), encoding="utf-8")
    for action in state.actions:
        logger.info("action: %s", action)
    for error in state.errors:
        logger.error("error: %s", error)

    if not args.dry_run:
        written = write_run(fs, state, ctx.llm.log, drift.events)
        logger.info("Written to Hopsworks: %s", written)
    if not state.forecast:
        logger.error("No forecast was produced")
        return 1
    logger.info("Agent run %s done", run_id)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
