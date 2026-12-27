"""Builds every API answer from Hopsworks (cached), with fallbacks when Hopsworks is down.

* Forecast, report, active alerts and drift scores come from the newer of Hopsworks and
  ``latest.json`` (Hopsworks reads lag the runs by hours), or from either alone.
* Models, SHAP and EDA come from files bundled with the API (registry versions when reachable).
* History, alert history and LLM calls need Hopsworks and answer 503 without it.

After a failed Hopsworks read, Hopsworks is skipped for ``retry_after_s`` so requests do not
each wait for the timeout while it is down.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any, TypeVar

import numpy as np
import pandas as pd

from api.cache import TtlCache
from api.data import TARGETS, Bundled, Reader, load_latest_json
from api.schemas import (
    AgentCall,
    AgentCallsResponse,
    AlertItem,
    AlertsResponse,
    DriftEvent,
    DriftResponse,
    EdaChart,
    EdaIndex,
    ExplainResponse,
    HistoryPoint,
    HistoryResponse,
    LatestResponse,
    Meta,
    ModelInfo,
    ModelsResponse,
    ReportResponse,
    RunAlert,
    RunsResponse,
    RunSummary,
    SystemResponse,
)
from src.agents.state import SERIES, AgentState, LatestSnapshot, Report
from src.config import CONFIG

logger = logging.getLogger(__name__)
T = TypeVar("T")

GUST_KEY = "wind_gust_kmh"
CALL_STATUSES = ("ok", "failed", "rejected", "fallback")
LLM_ATTEMPTS = ("ok", "failed", "rejected")  # "fallback" = template used, not an LLM call
RECENT_DAYS = 2  # runs read for "latest" answers


class UnavailableError(RuntimeError):
    """The data needed for an answer cannot be read right now (-> HTTP 503)."""


class NotFoundError(LookupError):
    """Unknown metric, target or chart (-> HTTP 404)."""


def _series_index() -> dict[str, tuple[str, str, str, float]]:
    """Ledger metric key -> (actual column, label, unit, scale from actual to forecast units)."""
    index = {
        key: (target, label, unit, scale) for target, (key, label, unit, scale) in SERIES.items()
    }
    index[GUST_KEY] = ("", "Wind gusts", "km/h", 1.0)  # Open-Meteo forecast; no actual stored
    return index


SERIES_BY_KEY = _series_index()


def records(frame: pd.DataFrame) -> list[dict[str, Any]]:
    """Rows as dicts with NaN/NaT turned into None."""
    if frame.empty:
        return []
    return frame.astype(object).where(frame.notna(), None).to_dict("records")


def _short(error: Exception) -> str:
    return f"{type(error).__name__}: {str(error)[:120]}"


def family_from_description(description: str | None) -> str | None:
    """Model family named at the start of a registry description ("ridge 24h-ahead ...")."""
    first = (description or "").split(" ", 1)[0]
    return first if first in CONFIG.training.families else None


class ApiService:
    """All endpoint logic; ``reader`` is None when Hopsworks credentials are not configured."""

    def __init__(
        self,
        reader: Reader | None,
        cache: TtlCache | None = None,
        latest_loader: Callable[[], LatestSnapshot] = load_latest_json,
        bundled: Bundled | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        retry_after_s: float = 60.0,
    ) -> None:
        self.reader = reader
        self.cache = cache or TtlCache(CONFIG.api.cache_ttl_s)
        self.latest_loader = latest_loader
        self.bundled = bundled or Bundled()
        self.now = now
        self.retry_after_s = retry_after_s
        self._down_until = 0.0

    # --- reading -----------------------------------------------------------------------------

    def _hops(self, key: str, load: Callable[[Reader], T]) -> tuple[T, datetime]:
        """A cached Hopsworks read; raises :class:`UnavailableError` when it cannot be done."""
        if self.reader is None:
            raise UnavailableError("Hopsworks is not configured")
        cached = self.cache.peek(key)
        if cached is None and time.monotonic() < self._down_until:
            raise UnavailableError("Hopsworks was unreachable a moment ago")
        reader = self.reader
        try:
            return self.cache.get(key, lambda: load(reader))
        except Exception as error:  # noqa: BLE001 - any read failure means "use a fallback"
            self._down_until = time.monotonic() + self.retry_after_s
            logger.warning("Hopsworks read %s failed: %s", key, _short(error))
            raise UnavailableError(_short(error)) from error

    def _since(self, days: float) -> datetime:
        return self.now() - timedelta(days=days)

    def _runs(self, days: int) -> tuple[list[AgentState], datetime]:
        return self._hops(f"runs:{days}", lambda r: unique_runs(r.runs(self._since(days))))

    def _latest_json(self) -> tuple[LatestSnapshot, datetime]:
        try:
            return self.cache.get("latest.json", self.latest_loader)
        except Exception as error:  # noqa: BLE001
            raise UnavailableError(f"no snapshot available ({_short(error)})") from error

    # --- forecast, report, alerts ------------------------------------------------------------

    @staticmethod
    def snapshot_from(runs: list[AgentState], now: datetime) -> LatestSnapshot:
        """A ``latest.json``-shaped snapshot of stored runs (report may be from an earlier run)."""
        state = runs[-1]
        with_report = next((r for r in reversed(runs) if r.report is not None), None)
        return LatestSnapshot(
            generated_at=now,
            run_id=state.run_id,
            issued_at=state.issued_at,
            snapshot_time=state.snapshot_time,
            current=state.features_snapshot,
            forecast=state.forecast,
            alerts=state.alerts,
            report=with_report.report if with_report else None,
            report_issued_at=with_report.issued_at if with_report else None,
            model_versions=state.model_versions,
            drift_scores=state.drift_scores,
            errors=state.errors,
            actions=state.actions,
        )

    def latest(self) -> LatestResponse:
        """The newer of Hopsworks' newest run and the published ``latest.json``.

        Hopsworks reads lag the agent runs by hours (rows reach the offline store through a
        periodic materialization job), while ``latest.json`` is pushed at the end of every
        run. So both are read and the newer run wins; either one alone is enough.
        """
        hops: LatestResponse | None = None
        try:
            runs, fetched = self._runs(RECENT_DAYS)
            if not runs:
                raise UnavailableError(f"no agent runs in the last {RECENT_DAYS} days")
            data = self.snapshot_from(runs, self.now())
            hops = LatestResponse(meta=Meta(source="hopsworks", fetched_at=fetched), data=data)
        except UnavailableError as error:
            hops_error = error
        try:
            snapshot, fetched = self._latest_json()
        except UnavailableError:
            if hops is None:
                raise
            return hops
        if hops is not None and hops.data.issued_at >= snapshot.issued_at:
            return hops
        if hops is not None:
            note = (
                f"Hopsworks is behind (newest run there: {hops.data.run_id}); serving latest.json"
            )
        else:
            note = f"Hopsworks unavailable ({hops_error}); serving latest.json"
        return LatestResponse(
            meta=Meta(source="latest.json", fetched_at=fetched, note=note), data=snapshot
        )

    def report(self) -> ReportResponse:
        latest = self.latest()
        data = latest.data
        run_id = data.run_id if data.report_issued_at == data.issued_at else None
        return ReportResponse(
            meta=latest.meta, run_id=run_id, issued_at=data.report_issued_at, report=data.report
        )

    def alerts(self, active: bool, days: int) -> AlertsResponse:
        if active:
            latest = self.latest()
            items = [
                AlertItem(run_id=latest.data.run_id, issued_at=latest.data.issued_at, alert=a)
                for a in latest.data.alerts
            ]
            return AlertsResponse(meta=latest.meta, active=True, days=None, alerts=items)
        runs, fetched = self._runs(days)
        items = [
            AlertItem(run_id=r.run_id, issued_at=r.issued_at, alert=a)
            for r in reversed(runs)
            for a in r.published_alerts
        ]
        return AlertsResponse(
            meta=Meta(source="hopsworks", fetched_at=fetched), active=False, days=days, alerts=items
        )

    # --- agent runs --------------------------------------------------------------------------

    @staticmethod
    def run_summary(
        state: AgentState | LatestSnapshot, report: Report | None, actions: list[str]
    ) -> RunSummary:
        return RunSummary(
            run_id=state.run_id,
            issued_at=state.issued_at,
            snapshot_time=state.snapshot_time,
            model_versions=state.model_versions,
            alerts=[
                RunAlert(**a.model_dump(include=set(RunAlert.model_fields))) for a in state.alerts
            ],
            report=report,
            drift_scores=state.drift_scores,
            actions=actions,
            errors=state.errors,
        )

    def runs(self, days: int) -> RunsResponse:
        """Agent runs, newest first. A newer run from ``latest.json`` is put on top."""
        items: list[RunSummary] = []
        meta: Meta | None = None
        try:
            stored, fetched = self._runs(days)
            items = [self.run_summary(r, r.report, r.actions) for r in reversed(stored)]
            meta = Meta(source="hopsworks", fetched_at=fetched)
        except UnavailableError as error:
            hops_error = error
        try:
            snap, fetched = self._latest_json()
        except UnavailableError:
            if meta is None:
                raise
            return RunsResponse(meta=meta, days=days, runs=items)
        if not items or snap.issued_at > items[0].issued_at:
            report = snap.report if snap.report_issued_at == snap.issued_at else None
            items.insert(0, self.run_summary(snap, report, snap.actions))
            if meta is None:
                note = f"Hopsworks unavailable ({hops_error}); only the newest run is shown"
                meta = Meta(source="latest.json", fetched_at=fetched, note=note)
            else:
                meta.note = "newest run from latest.json (Hopsworks is behind)"
        return RunsResponse(meta=meta, days=days, runs=items)

    # --- forecast vs actual ------------------------------------------------------------------

    def history(self, metric: str, days: int) -> HistoryResponse:
        """Past forecasts of ``metric`` (newest issue per hour) next to what actually happened."""
        if metric not in SERIES_BY_KEY:
            raise NotFoundError(f"unknown metric {metric!r}; use one of {sorted(SERIES_BY_KEY)}")
        column, label, unit, scale = SERIES_BY_KEY[metric]
        horizon = CONFIG.features.horizon_h / 24
        ledger, fetched = self._hops(
            f"ledger:{days}", lambda r: r.ledger(self._since(days + horizon))
        )
        start = pd.Timestamp(self._since(days))
        rows = pd.DataFrame()
        if not ledger.empty:
            rows = ledger[ledger["metric"] == metric].assign(
                target_time=lambda f: pd.to_datetime(f["target_time"], utc=True),
                issued_at=lambda f: pd.to_datetime(f["issued_at"], utc=True),
            )
            rows = rows[rows["target_time"] >= start].sort_values("issued_at")
            rows = rows.drop_duplicates("target_time", keep="last").sort_values("target_time")
        actual = pd.Series(dtype=float)
        if column and not rows.empty:
            frame, _ = self._hops(f"actuals:{days}", lambda r: r.actuals(self._since(days)))
            if not frame.empty and column in frame:
                times = pd.to_datetime(frame["timestamp"], utc=True)
                actual = pd.Series(frame[column].to_numpy(float) * scale, index=times)
        points = [
            HistoryPoint(
                target_time=row["target_time"],
                issued_at=row["issued_at"],
                forecast=row["value"],
                lower=row["lower"],
                upper=row["upper"],
                actual=_value(actual, row["target_time"]),
                model_version=int(row["model_version"]),
            )
            for row in records(rows)
        ]
        matured = [(p.actual, p.forecast) for p in points if p.actual is not None]
        mae = None
        if matured:
            truth, pred = np.array(matured).T
            if metric == "wind_direction_deg":
                diff = np.abs(truth - pred) % 360
                errors = np.minimum(diff, 360 - diff)
            else:
                errors = np.abs(truth - pred)
            mae = round(float(errors.mean()), 4)
        return HistoryResponse(
            meta=Meta(source="hopsworks", fetched_at=fetched),
            metric=metric,
            label=label,
            unit=unit,
            days=days,
            n_matured=len(matured),
            mae=mae,
            points=points,
        )

    # --- drift and LLM calls -----------------------------------------------------------------

    def drift(self, days: int) -> DriftResponse:
        cfg = CONFIG.drift
        thresholds = {"psi": cfg.psi_threshold, "mae_ratio": cfg.mae_ratio_threshold}
        latest = self.latest()
        try:
            frame, fetched = self._hops(
                f"drift:{days}", lambda r: r.drift_events(self._since(days))
            )
            events = [DriftEvent.model_validate(row) for row in records(frame)]
            events.sort(key=lambda e: e.detected_at, reverse=True)
            meta = Meta(source="hopsworks", fetched_at=fetched)
        except UnavailableError as error:
            events, meta = (
                [],
                latest.meta.model_copy(update={"note": f"drift events unavailable ({error})"}),
            )
        return DriftResponse(
            meta=meta,
            days=days,
            thresholds=thresholds,
            latest_run_id=latest.data.run_id,
            latest_scores=latest.data.drift_scores,
            events=events,
        )

    def calls(
        self, status: str | None, days: int, limit: int = 200, agent: str | None = None
    ) -> AgentCallsResponse:
        frame, fetched = self._hops(f"calls:{days}", lambda r: r.calls(self._since(days)))
        counts = {s: 0 for s in CALL_STATUSES}
        latency: dict[str, float] = {}
        if agent and not frame.empty:
            frame = frame[frame["agent"] == agent]
        if not frame.empty:
            counts |= {str(k): int(v) for k, v in frame["status"].value_counts().items()}
            ok = frame[frame["status"] == "ok"]
            latency = {
                str(k): round(float(v), 1)
                for k, v in ok.groupby("model")["latency_ms"].mean().items()
            }
            frame = frame.sort_values("created_at", ascending=False)
            if status == "not_ok":
                frame = frame[frame["status"] != "ok"]
            elif status:
                frame = frame[frame["status"] == status]
        calls = [AgentCall.model_validate(row) for row in records(frame.head(limit))]
        return AgentCallsResponse(
            meta=Meta(source="hopsworks", fetched_at=fetched),
            days=days,
            status=status,
            agent=agent,
            counts=counts,
            mean_latency_ms=latency,
            calls=calls,
        )

    # --- models, explanations, EDA -----------------------------------------------------------

    def models(self) -> ModelsResponse:
        comparison = self.bundled.comparison() or {}
        decisions = {d["target"]: d for d in comparison.get("decisions", [])}
        try:
            registry, fetched = self._hops("registry", lambda r: r.registry())
            meta = Meta(source="hopsworks", fetched_at=fetched)
        except UnavailableError as error:
            registry = {}
            meta = Meta(
                source="bundled", fetched_at=self.now(), note=f"registry unavailable ({error})"
            )
        models = []
        for target in TARGETS:
            _key, label, unit, _scale = SERIES[target]
            decision = decisions.get(target, {})
            versions = registry.get(target, [])
            newest = versions[-1] if versions else None
            metrics = newest["metrics"] if newest else {}
            models.append(
                ModelInfo(
                    target=target,
                    label=label,
                    unit=unit,
                    production_family=family_from_description(newest.get("description"))
                    if newest
                    else decision.get("production_family"),
                    registry_version=newest["version"]
                    if newest
                    else decision.get("champion_version"),
                    validation_rmse=metrics.get("rmse", decision.get("champion_rmse")),
                    validation_mae=metrics.get("validation_mae"),
                    baseline_rmse=metrics.get("baseline_rmse", decision.get("baseline_rmse")),
                    skill_vs_baseline=metrics.get("skill_rmse", decision.get("skill_rmse")),
                    skill_vs_climatology=decision.get("skill_vs_climatology"),
                    interval_coverage=metrics.get(
                        "interval_coverage", decision.get("interval_coverage")
                    ),
                    versions=[v["version"] for v in versions],
                )
            )
        return ModelsResponse(
            meta=meta,
            training_run_id=comparison.get("run_id"),
            trained_at=comparison.get("generated_at"),
            models=models,
            families=comparison.get("scores", []),
        )

    def explain(self, target: str) -> ExplainResponse:
        data = self.bundled.shap(target) if target in TARGETS else None
        if data is None:
            raise NotFoundError(f"no explanation for {target!r}; use one of {list(TARGETS)}")
        return ExplainResponse(
            meta=Meta(source="bundled", fetched_at=self.now()),
            target=target,
            family=data.get("family"),
            method=data.get("method"),
            global_importance=data.get("global_importance", []),
            latest=data.get("latest", []),
        )

    def eda_index(self) -> EdaIndex:
        return EdaIndex(
            meta=Meta(source="bundled", fetched_at=self.now()), charts=self.bundled.eda_names()
        )

    def eda(self, name: str) -> EdaChart:
        data = self.bundled.eda(name)
        if data is None:
            raise NotFoundError(f"no EDA chart {name!r}; see /eda for the list")
        return EdaChart(meta=Meta(source="bundled", fetched_at=self.now()), name=name, data=data)

    # --- pipeline health ---------------------------------------------------------------------

    def system(self) -> SystemResponse:
        """Freshness, run count, latest errors, LLM success and drift activity."""
        latest = self.latest()
        data, now = latest.data, self.now()
        notes = [latest.meta.note] if latest.meta.note else []
        runs_24h = 0
        try:
            runs, _ = self._runs(RECENT_DAYS)
            runs_24h = sum(1 for r in runs if r.issued_at >= now - timedelta(hours=24))
        except UnavailableError as error:
            notes.append(f"run count unavailable ({error})")
        calls_24h = {s: 0 for s in CALL_STATUSES}
        success = None
        try:
            frame, _ = self._hops("calls:1", lambda r: r.calls(self._since(1)))
            if not frame.empty:
                calls_24h |= {str(k): int(v) for k, v in frame["status"].value_counts().items()}
            attempts = sum(calls_24h[s] for s in LLM_ATTEMPTS)
            success = round(calls_24h["ok"] / attempts, 4) if attempts else None
        except UnavailableError as error:
            notes.append(f"LLM calls unavailable ({error})")
        drift_events = retrains = None
        try:
            frame, _ = self._hops("drift:7", lambda r: r.drift_events(self._since(7)))
            drift_events = len(frame)
            retrains = (
                0
                if frame.empty
                else int(
                    frame.loc[frame["action_taken"] == "retrain_triggered", "run_id"].nunique()
                )
            )
        except UnavailableError as error:
            notes.append(f"drift log unavailable ({error})")
        age = None
        if data.snapshot_time is not None:
            age = round((now - data.snapshot_time).total_seconds() / 3600, 2)
        return SystemResponse(
            meta=latest.meta.model_copy(update={"note": "; ".join(notes) or None}),
            latest_run_id=data.run_id,
            latest_issued_at=data.issued_at,
            data_hour=data.snapshot_time,
            data_age_h=age,
            runs_24h=runs_24h,
            latest_errors=data.errors,
            llm_calls_24h=calls_24h,
            llm_success_rate_24h=success,
            drift_events_7d=drift_events,
            retrains_triggered_7d=retrains,
            model_versions=data.model_versions,
        )

    def warm(self) -> None:
        """Fill the cache for the main pages (called in the background at startup)."""
        for name, fn in (("latest", self.latest), ("models", self.models), ("system", self.system)):
            try:
                fn()
            except Exception as error:  # noqa: BLE001 - warming is best effort
                logger.warning("Warm-up of %s failed: %s", name, _short(error))


def unique_runs(runs: list[AgentState]) -> list[AgentState]:
    """One state per run, oldest first. A re-run of the same hour stores its run again
    (same ``run_id``); the later copy wins."""
    newest: dict[str, AgentState] = {}
    for run in sorted(runs, key=lambda r: r.issued_at):
        newest[run.run_id] = run
    return sorted(newest.values(), key=lambda r: r.issued_at)


def _value(series: pd.Series, moment: pd.Timestamp) -> float | None:
    if series.empty or moment not in series.index:
        return None
    value = series.loc[moment]
    value = value.iloc[-1] if isinstance(value, pd.Series) else value
    return None if pd.isna(value) else round(float(value), 4)
