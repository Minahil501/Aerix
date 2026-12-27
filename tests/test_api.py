"""FastAPI service: every endpoint against fake Hopsworks reads, the cache and the fallbacks."""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.cache import TtlCache
from api.main import create_app
from api.service import ApiService
from src.agents.state import (
    AgentState,
    Alert,
    AlertMessages,
    ForecastPoint,
    LatestSnapshot,
    MetricForecast,
    Report,
)

NOW = datetime(2026, 12, 22, 12, tzinfo=UTC)
HOUR = timedelta(hours=1)


def _state(hours_ago: int, report: bool = False, alert: bool = True) -> AgentState:
    issued = NOW - hours_ago * HOUR
    points = [
        ForecastPoint(target_time=issued + (h + 1) * HOUR, value=200 + h, lower=180, upper=220)
        for h in range(24)
    ]
    alerts = []
    if alert:
        alerts.append(
            Alert(
                hazard="aqi",
                level="very_unhealthy",
                label="Very unhealthy",
                severity=3,
                audience="everyone",
                metric="aqi",
                unit="US AQI",
                threshold=201,
                peak_value=240,
                peak_time=issued + 5 * HOUR,
                start_time=issued + HOUR,
                end_time=issued + 9 * HOUR,
                messages=AlertMessages(public="a", sensitive_groups="b", outdoor_workers="c"),
                wording_source="openai/gpt-oss-120b",
                status="new" if hours_ago else "ongoing",
                published=bool(hours_ago),
            )
        )
    return AgentState(
        run_id=f"run-{hours_ago}",
        issued_at=issued,
        snapshot_time=issued,
        features_snapshot={"aqi": 210.0, "temperature_c": 14.0},
        model_versions={"aqi": "random_forest v1"},
        forecast={
            "aqi": MetricForecast(
                metric="aqi",
                label="AQI",
                unit="US AQI",
                model_name="random_forest",
                model_version=1,
                points=points,
            )
        },
        alerts=alerts,
        report=Report(
            headline="Smog stays",
            body="Air stays poor.",
            source="openai/gpt-oss-120b",
            reason="new alert",
        )
        if report
        else None,
        drift_scores={"psi_aqi": 4.5, "psi_temperature_c": 0.1},
        actions=["forecast: done"],
    )


class FakeReader:
    """Hopsworks stand-in that counts reads; ``fail=True`` makes every read raise."""

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.reads: list[str] = []

    def _read(self, name: str):
        self.reads.append(name)
        if self.fail:
            raise TimeoutError("Hopsworks timed out")

    def runs(self, since):
        self._read("runs")
        return [_state(2, report=True), _state(1), _state(0)]

    def ledger(self, since):
        self._read("ledger")
        times = pd.date_range(NOW - 6 * HOUR, NOW + 2 * HOUR, freq="h")
        older = pd.DataFrame(
            {
                "metric": "aqi",
                "target_time": times,
                "issued_at": times - 30 * HOUR,
                "value": 999.0,
                "lower": float("nan"),
                "upper": float("nan"),
                "model_version": 1,
            }
        )
        newest = older.assign(
            issued_at=times - 24 * HOUR,
            value=[200.0 + i for i in range(len(times))],
            lower=190.0,
            upper=230.0,
        )
        rain = newest.assign(metric="rain_probability_pct", value=50.0)
        return pd.concat([older, newest, rain], ignore_index=True)

    def actuals(self, since):
        self._read("actuals")
        times = pd.date_range(NOW - 10 * HOUR, NOW, freq="h")  # nothing after NOW yet
        return pd.DataFrame({"timestamp": times, "aqi": 205.0, "rain": 1.0})

    def drift_events(self, since):
        self._read("drift")
        return pd.DataFrame(
            [
                {
                    "event_id": "run-0:data:aqi",
                    "run_id": "run-0",
                    "detected_at": NOW,
                    "metric_or_feature": "aqi",
                    "drift_type": "data",
                    "score": 4.5,
                    "threshold": 0.2,
                    "action_taken": "retrain_triggered",
                },
                {
                    "event_id": "run-1:data:aqi",
                    "run_id": "run-1",
                    "detected_at": NOW - HOUR,
                    "metric_or_feature": "aqi",
                    "drift_type": "data",
                    "score": 4.4,
                    "threshold": 0.2,
                    "action_taken": "logged",
                },
            ]
        )

    def calls(self, since):
        self._read("calls")
        base = {"run_id": "run-0", "agent": "alert", "prompt": "p", "response": "r"}
        return pd.DataFrame(
            [
                base
                | {
                    "call_id": "c1",
                    "created_at": NOW - HOUR,
                    "model": "openai/gpt-oss-120b",
                    "status": "ok",
                    "latency_ms": 400,
                    "error": None,
                },
                base
                | {
                    "call_id": "c2",
                    "created_at": NOW,
                    "model": "openai/gpt-oss-120b",
                    "status": "failed",
                    "latency_ms": 90,
                    "error": "AuthenticationError",
                },
                base
                | {
                    "call_id": "c3",
                    "created_at": NOW,
                    "model": "template",
                    "status": "fallback",
                    "latency_ms": 0,
                    "error": None,
                },
            ]
        )

    def registry(self):
        self._read("registry")
        return {
            "aqi": [
                {
                    "version": 1,
                    "metrics": {
                        "rmse": 35.4,
                        "validation_mae": 25.2,
                        "baseline_rmse": 37.9,
                        "skill_rmse": 0.066,
                    },
                    "description": "random_forest 24h-ahead forecast of aqi.",
                }
            ],
            "wind_direction_deg": [
                {"version": 3, "metrics": {"rmse": 72.9}, "description": "random_forest ..."},
                {"version": 4, "metrics": {"rmse": 72.7}, "description": "ridge 24h-ahead ..."},
            ],
        }


def _snapshot() -> LatestSnapshot:
    return ApiService.snapshot_from([_state(3, report=True), _state(2)], NOW)


def _client(reader=None, latest=_snapshot) -> tuple[TestClient, ApiService]:
    service = ApiService(reader, TtlCache(600), latest_loader=latest, now=lambda: NOW)
    return TestClient(create_app(service, warm=False)), service


@pytest.fixture
def hops():
    reader = FakeReader()
    client, service = _client(reader)
    return client, reader


# --- forecast, report, alerts -----------------------------------------------------------------


def test_health_answers_without_reading_hopsworks(hops) -> None:
    client, reader = hops
    body = client.get("/health").json()
    assert body["status"] == "ok" and reader.reads == []


def test_latest_forecast_comes_from_the_newest_run(hops) -> None:
    client, _ = hops
    body = client.get("/forecast/latest").json()
    assert body["meta"]["source"] == "hopsworks"
    data = body["data"]
    assert data["run_id"] == "run-0" and len(data["forecast"]["aqi"]["points"]) == 24
    # The newest run wrote no report; the newest earlier report is shown with its own time.
    assert data["report"]["headline"] == "Smog stays"
    assert data["report_issued_at"].startswith((NOW - 2 * HOUR).strftime("%Y-%m-%dT%H"))


def test_cached_answer_is_fast_and_does_not_read_again(hops) -> None:
    client, reader = hops
    client.get("/forecast/latest")
    started = time.perf_counter()
    response = client.get("/forecast/latest")
    elapsed_ms = (time.perf_counter() - started) * 1000
    assert response.status_code == 200 and elapsed_ms < 300
    assert reader.reads == ["runs"]


def test_without_hopsworks_credentials_latest_json_is_served() -> None:
    """Acceptance: /forecast/latest still works with the Hopsworks credentials removed."""
    client, _ = _client(reader=None)
    body = client.get("/forecast/latest").json()
    assert body["meta"]["source"] == "latest.json" and "not configured" in body["meta"]["note"]
    assert body["data"]["run_id"] == "run-2"
    assert client.get("/report/latest").json()["report"]["headline"] == "Smog stays"
    assert client.get("/alerts").json()["alerts"][0]["alert"]["hazard"] == "aqi"


def test_newer_latest_json_wins_over_lagging_hopsworks() -> None:
    """Hopsworks reads lag the runs by hours; the hourly latest.json is then newer."""
    newer = _state(0).model_copy(update={"run_id": "run-new", "issued_at": NOW + HOUR})
    reader = FakeReader()
    client, _ = _client(reader, latest=lambda: ApiService.snapshot_from([newer], NOW))
    body = client.get("/forecast/latest").json()
    assert body["meta"]["source"] == "latest.json" and body["data"]["run_id"] == "run-new"
    assert "behind" in body["meta"]["note"] and "run-0" in body["meta"]["note"]
    assert client.get("/system").json()["latest_run_id"] == "run-new"


def test_hopsworks_answer_is_kept_when_latest_json_is_missing(hops) -> None:
    def missing():
        raise RuntimeError("no latest.json")

    client, _ = _client(FakeReader(), latest=missing)
    body = client.get("/forecast/latest").json()
    assert body["meta"]["source"] == "hopsworks" and body["data"]["run_id"] == "run-0"


def test_hopsworks_failure_falls_back_and_is_not_retried_at_once() -> None:
    reader = FakeReader(fail=True)
    client, _ = _client(reader)
    for _ in range(3):
        assert client.get("/forecast/latest").json()["meta"]["source"] == "latest.json"
    assert reader.reads == ["runs"]  # one failed read, then Hopsworks is skipped for a while


def test_history_needs_hopsworks_and_says_so() -> None:
    client, _ = _client(reader=None)
    response = client.get("/forecast/history", params={"metric": "aqi"})
    assert response.status_code == 503 and "not configured" in response.json()["detail"]


def test_report_and_alerts(hops) -> None:
    client, _ = hops
    report = client.get("/report/latest").json()
    assert report["report"]["source"] == "openai/gpt-oss-120b" and report["run_id"] is None
    active = client.get("/alerts", params={"active": True}).json()
    assert [a["alert"]["status"] for a in active["alerts"]] == ["ongoing"]
    history = client.get("/alerts", params={"active": False, "days": 3}).json()
    # Only published alerts, newest first.
    assert [a["run_id"] for a in history["alerts"]] == ["run-1", "run-2"]


def test_runs_newest_first_with_actions_and_reports(hops) -> None:
    client, _ = hops
    body = client.get("/runs", params={"days": 3}).json()
    assert body["meta"]["source"] == "hopsworks"
    assert [r["run_id"] for r in body["runs"]] == ["run-0", "run-1", "run-2"]
    oldest = body["runs"][-1]
    assert oldest["report"]["headline"] == "Smog stays" and body["runs"][0]["report"] is None
    assert oldest["alerts"][0]["status"] == "new" and "messages" not in oldest["alerts"][0]
    assert oldest["actions"] == ["forecast: done"]


def test_a_rerun_of_the_same_hour_is_listed_once() -> None:
    class RerunReader(FakeReader):
        def runs(self, since):
            first = _state(1)
            rerun = first.model_copy(update={"issued_at": first.issued_at + timedelta(minutes=30)})
            return [_state(2), first, rerun]

    client, _ = _client(RerunReader())
    runs = client.get("/runs").json()["runs"]
    assert [r["run_id"] for r in runs][-2:] == ["run-1", "run-2"]
    assert len({r["run_id"] for r in runs}) == len(runs)


def test_runs_put_a_newer_latest_json_run_on_top() -> None:
    newer = _state(0).model_copy(update={"run_id": "run-new", "issued_at": NOW + HOUR})
    client, _ = _client(FakeReader(), latest=lambda: ApiService.snapshot_from([newer], NOW))
    body = client.get("/runs").json()
    assert [r["run_id"] for r in body["runs"]][:2] == ["run-new", "run-0"]
    assert body["runs"][0]["actions"] == ["forecast: done"] and "behind" in body["meta"]["note"]
    without_hops, _ = _client(reader=None)
    only = without_hops.get("/runs").json()
    assert only["meta"]["source"] == "latest.json" and len(only["runs"]) == 1


# --- forecast vs actual -----------------------------------------------------------------------


def test_history_joins_the_newest_forecast_with_actuals(hops) -> None:
    client, _ = hops
    body = client.get("/forecast/history", params={"metric": "aqi", "days": 1}).json()
    points = body["points"]
    assert [p["forecast"] for p in points][:2] == [200.0, 201.0]  # 999 (older issue) dropped
    matured = [p for p in points if p["actual"] is not None]
    assert len(matured) == body["n_matured"] == 7  # NOW-6h .. NOW; later hours not yet known
    assert body["mae"] == pytest.approx(sum(abs(205 - (200 + i)) for i in range(7)) / 7, abs=1e-4)


def test_history_scales_rain_to_percent_and_rejects_unknown_metrics(hops) -> None:
    client, _ = hops
    rain = client.get(
        "/forecast/history", params={"metric": "rain_probability_pct", "days": 1}
    ).json()
    assert rain["unit"] == "%" and rain["mae"] == pytest.approx(50.0)  # forecast 50% vs rained
    assert client.get("/forecast/history", params={"metric": "nope"}).status_code == 404
    assert client.get("/forecast/history", params={"metric": "aqi", "days": 99}).status_code == 422


# --- drift, LLM calls, system -----------------------------------------------------------------


def test_drift_events_and_latest_scores(hops) -> None:
    client, _ = hops
    body = client.get("/drift").json()
    assert [e["action_taken"] for e in body["events"]] == ["retrain_triggered", "logged"]
    assert body["latest_scores"]["psi_aqi"] == 4.5
    assert body["thresholds"] == {"psi": 0.2, "mae_ratio": 1.5}


def test_agent_calls_failure_log_and_counts(hops) -> None:
    client, _ = hops
    body = client.get("/agent-calls", params={"status": "not_ok"}).json()
    assert {c["status"] for c in body["calls"]} == {"failed", "fallback"}
    assert body["counts"] == {"ok": 1, "failed": 1, "rejected": 0, "fallback": 1}
    assert body["mean_latency_ms"] == {"openai/gpt-oss-120b": 400.0}
    only_failed = client.get("/agent-calls", params={"status": "failed"}).json()
    assert [c["call_id"] for c in only_failed["calls"]] == ["c2"]
    assert client.get("/agent-calls", params={"status": "bad"}).status_code == 422
    alert = client.get("/agent-calls", params={"agent": "alert"}).json()
    assert alert["agent"] == "alert" and len(alert["calls"]) == 3
    report = client.get("/agent-calls", params={"agent": "report"}).json()
    assert report["calls"] == [] and sum(report["counts"].values()) == 0


def test_system_health_summary(hops) -> None:
    client, _ = hops
    body = client.get("/system").json()
    assert body["latest_run_id"] == "run-0" and body["runs_24h"] == 3
    assert body["data_age_h"] == 0.0
    assert body["llm_calls_24h"]["ok"] == 1 and body["llm_success_rate_24h"] == 0.5
    assert body["drift_events_7d"] == 2 and body["retrains_triggered_7d"] == 1


# --- models, explanations, EDA (bundled files) ------------------------------------------------


def test_models_combine_registry_and_training_results(hops) -> None:
    client, _ = hops
    body = client.get("/models").json()
    aqi = next(m for m in body["models"] if m["target"] == "aqi")
    assert aqi["validation_mae"] == 25.2 and aqi["versions"] == [1]
    assert aqi["production_family"] == "random_forest" and aqi["skill_vs_climatology"] > 0
    assert len(body["models"]) == 8 and body["families"]


def test_family_comes_from_the_newest_registry_version(hops) -> None:
    # The bundled comparison says random_forest; a later run promoted ridge as v4.
    client, _ = hops
    body = client.get("/models").json()
    wind = next(m for m in body["models"] if m["target"] == "wind_direction_deg")
    assert wind["registry_version"] == 4 and wind["production_family"] == "ridge"


def test_models_without_registry_use_the_bundled_results() -> None:
    client, _ = _client(reader=None)
    body = client.get("/models").json()
    assert body["meta"]["source"] == "bundled"
    assert all(m["production_family"] for m in body["models"])


def test_explanations_and_eda_charts(hops) -> None:
    client, _ = hops
    shap = client.get("/explain/aqi").json()
    assert shap["global_importance"][0]["feature"] and shap["latest"]
    assert client.get("/explain/nope").status_code == 404
    charts = client.get("/eda").json()["charts"]
    assert "05_daily_cycle" in charts
    assert "hour_pkt" in client.get("/eda/05_daily_cycle").json()["data"]
    assert client.get("/eda/..%2F.env").status_code == 404


def test_openapi_docs_are_served(hops) -> None:
    client, _ = hops
    assert client.get("/docs").status_code == 200
    paths = client.get("/openapi.json").json()["paths"]
    assert {"/forecast/latest", "/forecast/history", "/agent-calls", "/system"} <= set(paths)


# --- cache ------------------------------------------------------------------------------------


def test_cache_serves_stale_while_one_background_refresh_runs() -> None:
    clock = [0.0]
    cache = TtlCache(ttl_s=10, clock=lambda: clock[0])
    loads = []

    def load():
        loads.append(1)
        return len(loads)

    assert cache.get("k", load)[0] == 1
    clock[0] = 5
    assert cache.get("k", load)[0] == 1 and len(loads) == 1  # fresh: no reload
    clock[0] = 20
    assert cache.get("k", load)[0] == 1  # stale value returned at once ...
    cache._pool.shutdown(wait=True)  # ... while the refresh finishes in the background
    assert cache.peek("k") == 2


# --- training results published by train.yml (the `training` branch) -------------------------


class _Response:
    def __init__(self, status: int, body: object = None) -> None:
        self.status_code = status
        self._body = body

    def json(self) -> object:
        return self._body


def test_published_training_results_win_over_the_bundled_copy(monkeypatch, tmp_path) -> None:
    import api.data as data

    (tmp_path / "model_comparison.json").write_text('{"run_id": "bundled"}', encoding="utf-8")
    calls: list[str] = []

    def fake_get(url: str, timeout: float) -> _Response:
        calls.append(url)
        return _Response(200, {"run_id": "train-new"})

    monkeypatch.setattr(data.requests, "get", fake_get)
    bundled = data.Bundled(root=tmp_path, remote="https://example.test/training/")
    assert bundled.comparison() == {"run_id": "train-new"}
    assert bundled.comparison() == {"run_id": "train-new"}  # from the cache
    assert calls == ["https://example.test/training/model_comparison.json"]


def test_unreachable_training_results_fall_back_to_the_bundled_copy(monkeypatch, tmp_path) -> None:
    import api.data as data

    (tmp_path / "shap").mkdir()
    (tmp_path / "shap" / "aqi.json").write_text('{"family": "bundled"}', encoding="utf-8")

    def failing_get(url: str, timeout: float) -> _Response:
        raise data.requests.ConnectionError("offline")

    monkeypatch.setattr(data.requests, "get", failing_get)
    bundled = data.Bundled(root=tmp_path, remote="https://example.test/training")
    assert bundled.shap("aqi") == {"family": "bundled"}
    monkeypatch.setattr(data.requests, "get", lambda url, timeout: _Response(404))
    assert data.Bundled(root=tmp_path, remote="https://x.test").shap("aqi") == {"family": "bundled"}
