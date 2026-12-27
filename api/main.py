"""AgentWeather API (FastAPI): forecasts, report, alerts, drift, LLM calls, models, explanations.

Run locally: ``uv run uvicorn api.main:app --reload`` (OpenAPI docs at ``/docs``).
"""

from __future__ import annotations

import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.data import Bundled, HopsworksReader
from api.schemas import (
    AgentCallsResponse,
    AlertsResponse,
    DriftResponse,
    EdaChart,
    EdaIndex,
    ExplainResponse,
    Health,
    HistoryResponse,
    LatestResponse,
    ModelsResponse,
    ReportResponse,
    RunsResponse,
    SystemResponse,
)
from api.service import ApiService, NotFoundError, UnavailableError
from src.config import CONFIG, get_secrets

logger = logging.getLogger(__name__)
API_VERSION = "1.0.0"
cfg = CONFIG.api
Days = Annotated[int, Query(ge=1, le=cfg.max_days, description="How many days back")]


def default_service() -> ApiService:
    """Hopsworks when its credentials are set; otherwise only ``latest.json`` and bundled files."""
    secrets = get_secrets()
    configured = secrets.hopsworks_api_key is not None and bool(secrets.hopsworks_project)
    if not configured:
        logger.warning("HOPSWORKS_API_KEY/HOPSWORKS_PROJECT not set: serving fallbacks only")
    return ApiService(
        HopsworksReader() if configured else None,
        bundled=Bundled(remote=CONFIG.api.training_results_url),
    )


def create_app(service: ApiService | None = None, warm: bool = True) -> FastAPI:
    """Build the app. Tests pass their own service and ``warm=False``."""
    svc = service or default_service()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if warm:  # fill the cache in the background so the first visitor does not wait
            threading.Thread(target=svc.warm, name="cache-warm", daemon=True).start()
        yield

    app = FastAPI(
        title="AgentWeather API",
        version=API_VERSION,
        description=(
            "24h forecasts of six weather and air-quality metrics for Lahore, with alerts, a "
            "news-style report, drift monitoring and a log of every agent LLM call. Every "
            "answer says where it came from (`meta.source`) and when it was fetched."
        ),
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_origin_regex=cfg.cors_origin_regex,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    @app.exception_handler(UnavailableError)
    async def unavailable(_: Request, error: UnavailableError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": f"Data unavailable: {error}"})

    @app.exception_handler(NotFoundError)
    async def not_found(_: Request, error: NotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(error)})

    @app.get("/health", tags=["system"])
    def health() -> Health:
        """Liveness: answers at once, never touches Hopsworks."""
        return Health(time=datetime.now(UTC), version=API_VERSION, cached=svc.cache.keys())

    @app.get("/forecast/latest", tags=["forecast"])
    def forecast_latest() -> LatestResponse:
        """Current conditions, the 24h forecast of every metric (P10/P90 bands), alerts, report."""
        return svc.latest()

    @app.get("/forecast/history", tags=["forecast"])
    def forecast_history(
        metric: Annotated[str, Query(description="Series key, e.g. aqi or temperature_c")],
        days: Days = cfg.default_days,
    ) -> HistoryResponse:
        """Past forecasts next to what actually happened (forecast vs actual)."""
        return svc.history(metric, days)

    @app.get("/report/latest", tags=["agents"])
    def report_latest() -> ReportResponse:
        """The newest news-style weather report."""
        return svc.report()

    @app.get("/alerts", tags=["agents"])
    def alerts(
        active: Annotated[bool, Query(description="true: current alerts; false: history")] = True,
        days: Days = cfg.default_days,
    ) -> AlertsResponse:
        """Hazard alerts, each worded for the public, sensitive groups and outdoor workers."""
        return svc.alerts(active, days)

    @app.get("/runs", tags=["agents"])
    def runs(days: Days = cfg.default_days) -> RunsResponse:
        """Hourly agent runs, newest first: actions, alert decisions, reports, drift scores."""
        return svc.runs(days)

    @app.get("/drift", tags=["agents"])
    def drift(days: Days = cfg.default_days) -> DriftResponse:
        """Drift events (PSI data drift, MAE-ratio model drift) and the newest scores."""
        return svc.drift(days)

    @app.get("/agent-calls", tags=["agents"])
    def agent_calls(
        status: Literal["ok", "failed", "rejected", "fallback", "not_ok"] | None = None,
        days: Days = cfg.default_days,
        agent: Annotated[
            Literal["alert", "report"] | None, Query(description="Only this agent's calls")
        ] = None,
    ) -> AgentCallsResponse:
        """LLM call log. ``status=not_ok`` is the failure log (everything except ok)."""
        return svc.calls(status, days, agent=agent)

    @app.get("/models", tags=["models"])
    def models() -> ModelsResponse:
        """Production model per target with validation scores and skill vs the baselines."""
        return svc.models()

    @app.get("/explain/{target}", tags=["models"])
    def explain(target: str) -> ExplainResponse:
        """SHAP explanations: global feature importance and the latest forecasts' top drivers."""
        return svc.explain(target)

    @app.get("/eda", tags=["insights"])
    def eda_index() -> EdaIndex:
        """Names of the exploratory-analysis charts."""
        return svc.eda_index()

    @app.get("/eda/{name}", tags=["insights"])
    def eda_chart(name: str) -> EdaChart:
        """Data of one exploratory-analysis chart."""
        return svc.eda(name)

    @app.get("/system", tags=["system"])
    def system() -> SystemResponse:
        """Pipeline health: data age, runs in 24h, errors, LLM success rate, drift activity."""
        return svc.system()

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {"name": "AgentWeather API", "docs": "/docs", "health": "/health"}

    if not any(isinstance(h, logging.StreamHandler) for h in logging.getLogger().handlers):
        logging.basicConfig(
            level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s"
        )
    return app


app = create_app()
