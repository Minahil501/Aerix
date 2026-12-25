"""Typed responses. Every data endpoint returns ``{"meta": ..., ...}`` so the dashboard can show
where an answer came from and how old it is."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from src.agents.state import Alert, AlertStatus, LatestSnapshot, Report

Source = Literal["hopsworks", "latest.json", "bundled"]


class Meta(BaseModel):
    """Where the data came from and when it was fetched (cached answers keep their time)."""

    source: Source
    fetched_at: datetime
    note: str | None = None


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    time: datetime
    version: str
    cached: list[str] = Field(description="Cache keys currently held")


class LatestResponse(BaseModel):
    meta: Meta
    data: LatestSnapshot


class HistoryPoint(BaseModel):
    target_time: datetime
    issued_at: datetime
    forecast: float
    lower: float | None = None
    upper: float | None = None
    actual: float | None = None
    model_version: int


class HistoryResponse(BaseModel):
    meta: Meta
    metric: str
    label: str
    unit: str
    days: int
    n_matured: int = Field(description="Points whose actual value is known")
    mae: float | None = Field(description="Mean absolute error of the matured points")
    points: list[HistoryPoint]


class ReportResponse(BaseModel):
    meta: Meta
    run_id: str | None
    issued_at: datetime | None
    report: Report | None


class AlertItem(BaseModel):
    run_id: str
    issued_at: datetime
    alert: Alert


class AlertsResponse(BaseModel):
    meta: Meta
    active: bool
    days: int | None
    alerts: list[AlertItem]


class DriftEvent(BaseModel):
    event_id: str
    run_id: str
    detected_at: datetime
    metric_or_feature: str
    drift_type: Literal["data", "model"]
    score: float
    threshold: float
    action_taken: Literal["logged", "notified", "retrain_triggered"]


class DriftResponse(BaseModel):
    meta: Meta
    days: int
    thresholds: dict[str, float]
    latest_run_id: str | None
    latest_scores: dict[str, float] = Field(description="All scores of the newest run")
    events: list[DriftEvent]


CallStatus = Literal["ok", "failed", "rejected", "fallback"]


class AgentCall(BaseModel):
    call_id: str
    run_id: str
    created_at: datetime
    agent: str
    model: str
    status: CallStatus
    latency_ms: int
    error: str | None = None
    prompt: str
    response: str


class AgentCallsResponse(BaseModel):
    meta: Meta
    days: int
    status: str | None
    agent: str | None = None
    counts: dict[str, int] = Field(description="Calls per status over the whole window")
    mean_latency_ms: dict[str, float] = Field(description="Mean latency per model (ok calls)")
    calls: list[AgentCall]


class ModelInfo(BaseModel):
    target: str
    label: str
    unit: str
    production_family: str | None
    registry_version: int | None
    validation_rmse: float | None
    validation_mae: float | None
    baseline_rmse: float | None
    skill_vs_baseline: float | None
    skill_vs_climatology: float | None
    interval_coverage: float | None
    versions: list[int]


class ModelsResponse(BaseModel):
    meta: Meta
    training_run_id: str | None
    trained_at: datetime | None
    models: list[ModelInfo]
    families: list[dict[str, Any]] = Field(description="Validation scores of every family")


class ExplainResponse(BaseModel):
    meta: Meta
    target: str
    family: str | None
    method: str | None
    global_importance: list[dict[str, Any]]
    latest: list[dict[str, Any]]


class EdaIndex(BaseModel):
    meta: Meta
    charts: list[str]


class EdaChart(BaseModel):
    meta: Meta
    name: str
    data: Any


class SystemResponse(BaseModel):
    meta: Meta
    latest_run_id: str | None
    latest_issued_at: datetime | None
    data_hour: datetime | None
    data_age_h: float | None
    runs_24h: int
    expected_runs_24h: int = 24
    latest_errors: list[str]
    llm_calls_24h: dict[str, int]
    llm_success_rate_24h: float | None
    drift_events_7d: int | None
    retrains_triggered_7d: int | None
    model_versions: dict[str, str]


class RunAlert(BaseModel):
    """What the Alert Agent decided for one hazard in one run (wording left out)."""

    hazard: str
    level: str
    label: str
    severity: int
    status: AlertStatus
    published: bool
    peak_value: float
    peak_time: datetime
    unit: str
    wording_source: str | None


class RunSummary(BaseModel):
    """One hourly agent run without its forecast: decisions, report, drift scores, errors."""

    run_id: str
    issued_at: datetime
    snapshot_time: datetime | None
    model_versions: dict[str, str]
    alerts: list[RunAlert]
    report: Report | None = Field(description="Only when this run wrote a new report")
    drift_scores: dict[str, float]
    actions: list[str] = Field(description="What each agent did, in order")
    errors: list[str]


class RunsResponse(BaseModel):
    meta: Meta
    days: int
    runs: list[RunSummary] = Field(description="Newest first")
