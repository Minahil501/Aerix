"""Drift Agent (Phase 5): data drift (PSI) and model drift (MAE ratio).

Phase 4 wires the node into the graph; the checks, `drift_log` rows and the retraining
trigger are added in Phase 5.
"""

from __future__ import annotations

from src.agents.state import AgentState


def run_drift(state: AgentState) -> tuple[dict[str, float], list[str]]:
    """Drift scores and actions for this run (none until Phase 5)."""
    return {}, ["drift: not checked yet (Phase 5)"]
