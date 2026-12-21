"""The hourly agent graph (spec §5).

    START -> Forecast -> Alert -(new alert OR 06:00 PKT)-> Report -> Drift -> END
                             \\------------(otherwise)------------/

Data sources and the LLM come in through :class:`AgentContext`, so tests run the same graph
on fixtures. A node that fails records the error in the state and the run continues: the
ledger, call log and run state are still written.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import pandas as pd
from langgraph.graph import END, START, StateGraph

from src.agents.alert import PastAlert, run_alerts
from src.agents.drift import DriftContext, run_drift
from src.agents.forecast import ModelLoader, forecast_models, gust_forecast, snapshot
from src.agents.llm import LlmContext
from src.agents.report import report_reason, write_report
from src.agents.state import AgentState
from src.training.targets import MODEL_TARGETS

logger = logging.getLogger(__name__)


@dataclass
class AgentContext:
    """What the agents read from and write to during one run."""

    run_id: str
    now: datetime
    load_features: Callable[[], pd.DataFrame]
    load_model: ModelLoader
    load_gusts: Callable[[], pd.DataFrame]
    llm: LlmContext
    history: dict[str, PastAlert] = field(default_factory=dict)
    drift: DriftContext | None = None


Node = Callable[[AgentState], dict[str, Any]]


def _safe(name: str, node: Node) -> Node:
    """Record a node's failure in ``errors`` instead of stopping the run."""

    def wrapped(state: AgentState) -> dict[str, Any]:
        try:
            return node(state)
        except Exception as error:  # noqa: BLE001 - the run must always finish and be logged
            logger.exception("%s agent failed", name)
            return {"errors": [*state.errors, f"{name}: {type(error).__name__}: {error}"]}

    return wrapped


def build_graph(ctx: AgentContext) -> Any:
    """Compile the graph for one run."""

    def forecast(state: AgentState) -> dict[str, Any]:
        frame = ctx.load_features()
        moment, values = snapshot(frame)
        forecasts, versions, errors = forecast_models(frame, ctx.load_model)
        times = sorted({p.target_time for s in forecasts.values() for p in s.points})
        try:
            gusts = gust_forecast(ctx.load_gusts(), [pd.Timestamp(t) for t in times])
            if gusts is not None:
                forecasts[gusts.metric] = gusts
        except Exception as error:  # noqa: BLE001 - optional input for one alert rule
            errors.append(f"forecast: gust forecast unavailable ({type(error).__name__})")
        actions = [
            f"forecast: {len(forecasts)} series from the newest hour {moment:%Y-%m-%d %H:%M} UTC"
        ]
        return {
            "snapshot_time": moment.to_pydatetime(),
            "features_snapshot": values,
            "forecast": forecasts,
            "model_versions": versions,
            "actions": [*state.actions, *actions],
            "errors": [*state.errors, *errors],
        }

    def alert(state: AgentState) -> dict[str, Any]:
        alerts, actions = run_alerts(state.forecast, ctx.history, state.issued_at, ctx.llm)
        return {"alerts": alerts, "actions": [*state.actions, *actions]}

    def report(state: AgentState) -> dict[str, Any]:
        reason = report_reason(state) or "requested"
        written = write_report(state, reason, ctx.llm)
        action = f"report written ({reason}; wording: {written.source})"
        return {"report": written, "actions": [*state.actions, action]}

    def drift(state: AgentState) -> dict[str, Any]:
        if ctx.drift is None:
            return {"actions": [*state.actions, "drift: not checked (no drift inputs)"]}
        loaded = {t.name: ctx.load_model(t.name) for t in MODEL_TARGETS}
        result = run_drift(ctx.drift, {k: m for k, m in loaded.items() if m is not None})
        return {
            "drift_scores": result.scores,
            "actions": [*state.actions, *result.actions],
            "errors": [*state.errors, *result.errors],
        }

    def after_alert(state: AgentState) -> str:
        return "report" if state.forecast and report_reason(state) else "drift"

    graph = StateGraph(AgentState)
    for name, node in (
        ("forecast", forecast),
        ("alert", alert),
        ("report", report),
        ("drift", drift),
    ):
        graph.add_node(name, _safe(name, node))
    graph.add_edge(START, "forecast")
    graph.add_edge("forecast", "alert")
    graph.add_conditional_edges("alert", after_alert, {"report": "report", "drift": "drift"})
    graph.add_edge("report", "drift")
    graph.add_edge("drift", END)
    return graph.compile()


def run_graph(ctx: AgentContext) -> AgentState:
    """Run the graph once and return the final state."""
    initial = AgentState(run_id=ctx.run_id, issued_at=ctx.now)
    result = build_graph(ctx).invoke(initial)
    return result if isinstance(result, AgentState) else AgentState.model_validate(result)
