"""Shared state of one hourly agent run (spec §5), passed through the LangGraph graph.

The whole state is stored as one `agent_runs` row after each run and written to
``latest.json`` for the API and dashboard.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

AUDIENCES: tuple[str, ...] = ("public", "sensitive_groups", "outdoor_workers")
AlertStatus = Literal["new", "escalated", "reminder", "ongoing"]
PUBLISHED_STATUSES: frozenset[str] = frozenset({"new", "escalated", "reminder"})


class ForecastPoint(BaseModel):
    """One forecast hour. ``lower``/``upper`` are the P10/P90 band where the model has one."""

    target_time: datetime
    value: float
    lower: float | None = None
    upper: float | None = None


class MetricForecast(BaseModel):
    """The next 24 hours of one forecast series (e.g. ``aqi`` or ``rain_probability_pct``)."""

    metric: str
    label: str
    unit: str
    model_name: str
    model_version: int | None = None
    points: list[ForecastPoint]


class AlertMessages(BaseModel):
    """Alert wording for the three audiences of the Alert Agent."""

    public: str
    sensitive_groups: str
    outdoor_workers: str


class Alert(BaseModel):
    """A hazard found by the fixed rules in :mod:`src.agents.alert`.

    The rules decide everything here except ``messages``, which the LLM (or a template)
    writes. ``severity`` orders the levels of one hazard (higher is worse).
    """

    hazard: str
    level: str
    label: str
    severity: int
    audience: Literal["sensitive_groups", "everyone"]
    metric: str
    unit: str
    threshold: float
    comparison: Literal[">=", "<="] = ">="
    peak_value: float
    peak_time: datetime
    start_time: datetime
    end_time: datetime
    status: AlertStatus = "new"
    published: bool = True
    messages: AlertMessages | None = None
    wording_source: str | None = None
    first_issued_at: datetime | None = None


class Report(BaseModel):
    """The news-style weather report."""

    headline: str
    body: str
    source: str
    reason: str


class AgentState(BaseModel):
    """Everything one run knows and decides. Nodes return only the fields they change."""

    run_id: str
    issued_at: datetime
    snapshot_time: datetime | None = None
    features_snapshot: dict[str, float | None] = Field(default_factory=dict)
    model_versions: dict[str, str] = Field(default_factory=dict)
    forecast: dict[str, MetricForecast] = Field(default_factory=dict)
    alerts: list[Alert] = Field(default_factory=list)
    report: Report | None = None
    drift_scores: dict[str, float] = Field(default_factory=dict)
    actions: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)

    @property
    def published_alerts(self) -> list[Alert]:
        return [a for a in self.alerts if a.published]
