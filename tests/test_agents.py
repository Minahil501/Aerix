"""Phase 4: alert rules, publishing cadence, LLM fallback + grounding, and the full graph."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from src.agents import alert as alert_module
from src.agents.alert import (
    PastAlert,
    decide_status,
    find_hazards,
    heat_index_c,
    run_alerts,
)
from src.agents.forecast import LoadedModel
from src.agents.graph import AgentContext, run_graph
from src.agents.llm import LlmContext, allowed_numbers, call_llm, numbers_in, ungrounded
from src.agents.state import AUDIENCES, AlertMessages, ForecastPoint, MetricForecast
from src.agents.templates import (
    alert_facts,
    alert_template,
    facts_text,
    report_facts,
    report_template,
)
from src.config import BASE_COLUMNS, CONFIG
from src.ingestion.features import build_features
from src.training.models import train_family
from src.training.targets import MODEL_TARGETS, feature_columns

NOW = datetime(2026, 12, 21, 9, tzinfo=UTC)  # 14:00 PKT


# --- fixtures ------------------------------------------------------------------------------


def _series(metric: str, unit: str, values: list[float], start: datetime = NOW) -> MetricForecast:
    points = [
        ForecastPoint(target_time=start + timedelta(hours=i + 1), value=v)
        for i, v in enumerate(values)
    ]
    return MetricForecast(metric=metric, label=metric, unit=unit, model_name="test", points=points)


def _calm() -> dict[str, MetricForecast]:
    """24 hours with no hazard at all."""
    flat = [0.0] * 24
    return {
        "aqi": _series("aqi", "US AQI", [60.0] * 24),
        "temperature_c": _series("temperature_c", "°C", [22.0] * 24),
        "humidity_pct": _series("humidity_pct", "%", [50.0] * 24),
        "uv_index": _series("uv_index", "UV index", [3.0] * 24),
        "precipitation_mm": _series("precipitation_mm", "mm", flat),
        "rain_probability_pct": _series("rain_probability_pct", "%", [5.0] * 24),
        "wind_gust_kmh": _series("wind_gust_kmh", "km/h", [15.0] * 24),
    }


class FakeClient:
    """Returns ``reply`` (a callable of the prompt) or raises ``error``."""

    def __init__(self, reply=None, error: Exception | None = None) -> None:
        self.reply, self.error, self.calls = reply, error, []

    def complete(self, model: str, system: str, user: str) -> str:
        self.calls.append(model)
        if self.error is not None:
            raise self.error
        return self.reply(user)


def _alert_reply(text: str = "Air will be poor. Take care outdoors."):
    return lambda _user: json.dumps({a: text for a in AUDIENCES})


def _report_reply(body: str = "A calm day ahead with dry weather."):
    return lambda _user: json.dumps({"headline": "Calm day in Lahore", "body": body})


def _hourly(hours: int = 24 * 12, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range(NOW - timedelta(hours=hours - 1), NOW, freq="h", name="timestamp")
    day = 2 * np.pi * idx.hour.to_numpy() / 24
    df = pd.DataFrame(index=idx)
    df["temperature_c"] = 20 + 6 * np.sin(day) + rng.normal(0, 1, hours)
    df["humidity_pct"] = np.clip(60 - 15 * np.sin(day) + rng.normal(0, 5, hours), 5, 100)
    df["precipitation_mm"] = np.where(rng.random(hours) < 0.08, rng.exponential(2, hours), 0.0)
    df["wind_speed_kmh"] = np.abs(5 + 2 * np.sin(day) + rng.normal(0, 1.5, hours))
    df["wind_direction_deg"] = (180 + 60 * np.sin(day) + rng.normal(0, 30, hours)) % 360
    df["uv_index"] = np.clip(5 * np.sin(2 * np.pi * (idx.hour.to_numpy() - 6) / 24), 0, None)
    for column, level in (("pm2_5", 150), ("pm10", 250), ("no2", 20), ("o3", 60)):
        df[column] = level + 20 * np.cos(day) + rng.normal(0, 5, hours)
    df["aqi"] = 230 + 30 * np.cos(day) + rng.normal(0, 8, hours)  # smog: alerts must fire
    for column in BASE_COLUMNS:
        df[f"is_imputed_{column}"] = False
    return df


@pytest.fixture(scope="module")
def features() -> pd.DataFrame:
    return build_features(_hourly())


@pytest.fixture(scope="module")
def models(features: pd.DataFrame) -> dict[str, LoadedModel]:
    labelled = features.index[features["target_aqi_24h"].notna()]
    fitted = train_family("ridge", features, labelled, feature_columns(features), MODEL_TARGETS)
    return {name: LoadedModel(f, None, 1) for name, f in fitted.items()}


def _context(features, models, client, history=None, now=NOW) -> AgentContext:
    gusts = pd.DataFrame(
        {"wind_gust_kmh": 20.0},
        index=pd.date_range(now, now + timedelta(hours=30), freq="h", name="timestamp"),
    )
    return AgentContext(
        run_id="test-run",
        now=now,
        load_features=lambda: features,
        load_model=models.get,
        load_gusts=lambda: gusts,
        llm=LlmContext(run_id="test-run", client=client),
        history=history or {},
    )


# --- alert rules ---------------------------------------------------------------------------


def test_calm_forecast_has_no_alerts() -> None:
    assert find_hazards(_calm()) == []


@pytest.mark.parametrize(
    ("aqi", "level", "audience"),
    [
        (100, None, None),
        (101, "unhealthy_sensitive", "sensitive_groups"),
        (151, "unhealthy", "everyone"),
        (301, "hazardous", "everyone"),
    ],
)
def test_aqi_levels_follow_us_epa(aqi: float, level: str | None, audience: str | None) -> None:
    forecast = _calm()
    forecast["aqi"] = _series("aqi", "US AQI", [60.0] * 10 + [aqi] * 4 + [60.0] * 10)
    found = {a.hazard: a for a in find_hazards(forecast)}
    if level is None:
        assert "aqi" not in found
        return
    alert = found["aqi"]
    assert (alert.level, alert.audience, alert.peak_value) == (level, audience, aqi)
    assert alert.start_time == NOW + timedelta(hours=11)
    assert alert.end_time == NOW + timedelta(hours=14)


def test_uv_heat_cold_and_gust_rules() -> None:
    forecast = _calm()
    forecast["uv_index"] = _series("uv_index", "UV index", [3.0] * 12 + [8.4] + [3.0] * 11)
    forecast["temperature_c"] = _series("temperature_c", "°C", [3.5] * 6 + [38.0] * 18)
    forecast["wind_gust_kmh"] = _series("wind_gust_kmh", "km/h", [10.0] * 23 + [41.0])
    found = {a.hazard: a for a in find_hazards(forecast)}
    assert found["uv"].level == "very_high"
    assert found["heat"].level == "hot" and found["heat"].audience == "sensitive_groups"
    assert found["cold"].level == "cold" and found["cold"].peak_value == 3.5
    assert found["wind_gust"].peak_value == 41.0


def test_heat_index_matches_noaa_table() -> None:
    # NOAA table: 95 °F at 50% humidity feels like ~105 °F (40.6 °C); 90 °F at 70% ~106 °F.
    assert heat_index_c(np.array([35.0]), np.array([50.0]))[0] == pytest.approx(40.6, abs=0.5)
    assert heat_index_c(np.array([32.2]), np.array([70.0]))[0] == pytest.approx(41.1, abs=0.5)
    # Dry heat (Lahore in June) stays near the air temperature.
    assert heat_index_c(np.array([42.0]), np.array([15.0]))[0] < 42.0


def test_humid_heat_alert_uses_the_heat_index() -> None:
    forecast = _calm()
    forecast["temperature_c"] = _series("temperature_c", "°C", [36.0] * 24)
    forecast["humidity_pct"] = _series("humidity_pct", "%", [30.0] * 12 + [60.0] * 12)
    found = {a.hazard: a for a in find_hazards(forecast)}
    assert found["heat_index"].start_time == NOW + timedelta(hours=13)  # only when humid


def test_rain_rules_use_three_hour_totals_and_chance() -> None:
    def rain(per_hour: float, chance: float) -> dict[str, MetricForecast]:
        forecast = _calm()
        hours = [0.0] * 10 + [per_hour] * 3 + [0.0] * 11
        forecast["precipitation_mm"] = _series("precipitation_mm", "mm", hours)
        forecast["rain_probability_pct"] = _series("rain_probability_pct", "%", [chance] * 24)
        return {a.hazard: a for a in find_hazards(forecast)}

    heavy = rain(4.0, 30.0)["rain"]  # 12 mm in 3h: heavy rain whatever the chance
    assert heavy.level == "heavy_rain" and heavy.peak_value == 12.0
    assert "rain" not in rain(2.5, 30.0)  # 7.5 mm in 3h at a low chance: no alert
    likely = rain(2.5, 85.0)["rain"]  # 7.5 mm in 3h at 85%: heavy rain likely
    assert likely.level == "heavy_rain_likely" and likely.peak_value == 7.5


# --- publishing cadence ------------------------------------------------------------------------


def _aqi_alert(value: float = 180.0):
    forecast = _calm()
    forecast["aqi"] = _series("aqi", "US AQI", [value] * 24)
    return next(a for a in find_hazards(forecast) if a.hazard == "aqi")


def _calm_with_aqi(value: float) -> dict[str, MetricForecast]:
    forecast = _calm()
    forecast["aqi"] = _series("aqi", "US AQI", [value] * 24)
    return forecast


def _past(severity: int, hours_ago: float, alert=None) -> PastAlert:
    """The last published alert; its wording states the facts of ``alert`` (default 180)."""
    issued = NOW - timedelta(hours=hours_ago)
    worded = alert or _aqi_alert()
    return PastAlert(
        severity,
        issued,
        issued - timedelta(hours=10),
        alert_template(worded),
        "x",
        alert_facts(worded),
    )


@pytest.mark.parametrize(
    ("previous", "status", "published"),
    [
        (None, "new", True),
        (_past(1, 1), "escalated", True),  # 101-150 -> 151+: worse, publish now
        (_past(2, 2), "ongoing", False),  # same level, last message 2h ago
        (_past(2, 6), "reminder", True),  # same level for 6h: remind
        (_past(3, 1), "ongoing", False),  # improved: listed, not re-published
    ],
)
def test_alerts_publish_when_new_or_worse_and_remind_every_six_hours(previous, status, published):
    alert = decide_status(_aqi_alert(), previous, NOW)
    assert (alert.status, alert.published) == (status, published)
    if status == "ongoing":
        # The newest wording already states these facts, so it is kept (no LLM call).
        assert alert.messages is not None and alert.wording_source == "x"
    if previous is not None:
        assert alert.first_issued_at == previous.first_issued_at


def test_ongoing_alert_is_reworded_when_the_forecast_moves() -> None:
    """An ongoing alert must not keep stating an old peak (seen live: 318 vs 331)."""
    llm = LlmContext(run_id="r", client=FakeClient(_alert_reply("AQI peaks at 190.")))
    moved = _past(2, 2, alert=_aqi_alert(185.0))  # last wording said 185
    alerts, actions = run_alerts(_calm_with_aqi(190.0), {"aqi": moved}, NOW, llm)
    alert = alerts[0]
    assert (alert.status, alert.published) == ("ongoing", False)  # not re-published
    assert alert.wording_source == CONFIG.agents.groq_primary_model
    assert alert.messages.public == "AQI peaks at 190." and "re-worded" in actions[0]
    # Unchanged facts: the stored wording is reused without an LLM call.
    llm.client.calls.clear()
    same = _past(2, 2, alert=_aqi_alert(190.0))
    alerts, _ = run_alerts(_calm_with_aqi(190.0), {"aqi": same}, NOW, llm)
    assert alerts[0].wording_source == "x" and llm.client.calls == []


def test_history_keeps_the_newest_wording_of_an_ongoing_alert() -> None:
    from src.agents.state import AgentState
    from src.agents.store import alert_history

    first = decide_status(_aqi_alert(185.0), None, NOW - timedelta(hours=2))
    first = first.model_copy(update={"messages": alert_template(first), "wording_source": "m1"})
    later = _aqi_alert(190.0).model_copy(
        update={"status": "ongoing", "published": False, "wording_source": "m2"}
    )
    later = later.model_copy(update={"messages": alert_template(later)})
    states = [
        AgentState(run_id="a", issued_at=NOW - timedelta(hours=2), alerts=[first]),
        AgentState(run_id="b", issued_at=NOW - timedelta(hours=1), alerts=[later]),
    ]
    past = alert_history(states)["aqi"]
    assert past.issued_at == NOW - timedelta(hours=2)  # publication time is kept
    assert past.wording_source == "m2" and past.wording_facts == alert_facts(later)


# --- LLM: fallback chain and grounding -----------------------------------------------------------


def test_grounding_reads_numbers_but_not_pollutant_names() -> None:
    assert numbers_in("PM2.5 and NO2 push AQI to 182 by 14:00, -3.5 °C") == [182.0, 14.0, 0.0, -3.5]
    allowed = allowed_numbers("- forecast peak: AQI 182 at 14:00 PKT on 21 Dec")
    assert ungrounded(["AQI near 182 by 2 pm on the 21st"], allowed) == []  # 12-hour clock ok
    assert ungrounded(["AQI reaches 250 by 2 pm"], allowed) == [250.0]


def test_wrong_number_is_rejected_then_next_tier_is_used() -> None:
    alert = _aqi_alert()
    facts = facts_text(alert_facts(alert))
    wrong = FakeClient(_alert_reply("AQI will hit 999 today."))
    ctx = LlmContext(run_id="r", client=wrong)
    result = call_llm(
        ctx,
        agent="alert",
        system="s",
        user=facts,
        facts=facts,
        parse=lambda raw: AlertMessages(**json.loads(raw)),
        texts=lambda m: [m.public],
        template=lambda: alert_template(alert),
    )
    assert [c.status for c in ctx.log] == ["rejected", "rejected", "fallback"]
    assert "999" in ctx.log[0].error and result.source == "template"


def test_invalid_key_falls_back_to_templates_for_alerts_and_report(features, models) -> None:
    """Acceptance: with a broken Groq key, alerts and the report still come from templates,
    and `failed` + `fallback` rows are logged."""
    broken = FakeClient(error=RuntimeError("401 Invalid API Key"))
    ctx = _context(features, models, broken)
    state = run_graph(ctx)
    assert state.alerts and all(a.wording_source == "template" for a in state.alerts if a.published)
    assert state.report is not None and state.report.source == "template"
    statuses = [c.status for c in ctx.llm.log]
    assert statuses.count("fallback") == len(state.published_alerts) + 1  # + the report
    assert statuses.count("failed") == 2 * statuses.count("fallback")  # both Groq tiers
    assert all("Invalid API Key" in c.error for c in ctx.llm.log if c.status == "failed")


def test_templates_are_always_grounded(features, models) -> None:
    state = run_graph(_context(features, models, FakeClient(error=RuntimeError("down"))))
    for alert in state.alerts:
        facts = allowed_numbers(facts_text(alert_facts(alert)))
        assert ungrounded(list(alert.messages.model_dump().values()), facts) == []
    report = report_template(state, "test")
    assert (
        ungrounded([report.headline, report.body], allowed_numbers(facts_text(report_facts(state))))
        == []
    )


# --- the whole graph -----------------------------------------------------------------------------


def test_graph_forecasts_every_metric_and_publishes_llm_wording(features, models) -> None:
    client = FakeClient(
        lambda user: _report_reply()(user) if "report" in user else _alert_reply()(user)
    )
    ctx = _context(features, models, client)
    state = run_graph(ctx)
    assert not state.errors
    expected = {
        "aqi",
        "temperature_c",
        "precipitation_mm",
        "rain_probability_pct",
        "humidity_pct",
        "uv_index",
        "wind_speed_kmh",
        "wind_direction_deg",
        "wind_gust_kmh",
    }
    assert set(state.forecast) == expected
    assert all(len(s.points) == CONFIG.features.horizon_h for s in state.forecast.values())
    first = state.forecast["aqi"].points[0].target_time
    assert first == NOW + timedelta(hours=1)  # newest row + 24h - 23h
    assert any(a.hazard == "aqi" for a in state.alerts)  # the fixture is smoggy
    assert all(a.wording_source == CONFIG.agents.groq_primary_model for a in state.published_alerts)
    assert state.report is not None and state.report.source == CONFIG.agents.groq_primary_model
    assert all(c.status == "ok" for c in ctx.llm.log)


def test_no_report_without_new_alert_outside_six_am(features, models, monkeypatch) -> None:
    calm = FakeClient(_alert_reply())
    history = {
        "aqi": PastAlert(3, NOW - timedelta(hours=1), NOW - timedelta(hours=5), None, "x"),
    }
    monkeypatch.setattr(alert_module, "find_hazards", lambda forecast: [_aqi_alert()])
    state = run_graph(_context(features, models, calm, history=history))
    assert [a.status for a in state.alerts] == ["ongoing"]
    # The level went down since the last message, so only the alert is re-worded: no report.
    assert state.report is None and calm.calls == [CONFIG.agents.groq_primary_model]
    six_am = run_graph(
        _context(features, models, calm, history=history, now=NOW - timedelta(hours=8))
    )
    assert six_am.report is not None  # 01:00 UTC = 06:00 PKT


def test_missing_model_is_an_error_not_a_crash(features, models) -> None:
    partial = {k: v for k, v in models.items() if k != "uv_index"}
    state = run_graph(_context(features, partial, FakeClient(error=RuntimeError("x"))))
    assert "uv_index" not in state.forecast and "aqi" in state.forecast
    assert any("uv_index" in e for e in state.errors)


# --- logs written to Hopsworks, history read back ------------------------------------------------


class FakeJob:
    def __init__(self, fail: bool = False) -> None:
        self.job_schedule, self.fail, self.schedules = None, fail, []

    def schedule(self, cron_expression: str, start_time=None):
        if self.fail:
            raise RuntimeError("scheduler unavailable")
        self.schedules.append(cron_expression)
        self.job_schedule = type(
            "Schedule", (), {"cron_expression": cron_expression, "enabled": True}
        )


class FakeGroup:
    def __init__(self, name: str, fail_schedule: bool = False) -> None:
        self.name, self.inserts, self.options = name, [], []
        self.materialization_job = FakeJob(fail_schedule)

    def insert(self, frame: pd.DataFrame, write_options=None) -> None:
        self.inserts.append(frame)
        self.options.append(write_options)


class FakeFeatureStore:
    def __init__(self, fail_schedule: bool = False) -> None:
        self.groups: dict[str, FakeGroup] = {}
        self.fail_schedule = fail_schedule

    def get_or_create_feature_group(self, name: str, **kwargs) -> FakeGroup:
        assert kwargs["primary_key"] and kwargs["event_time"]
        return self.groups.setdefault(name, FakeGroup(name, self.fail_schedule))


def test_run_is_written_once_per_group_with_its_run_id(features, models) -> None:
    from src.logging.writers import write_run

    ctx = _context(features, models, FakeClient(error=RuntimeError("down")))
    state = run_graph(ctx)
    fs = FakeFeatureStore()
    written = write_run(fs, state, ctx.llm.log)
    cfg = CONFIG.feature_store
    assert set(fs.groups) == {cfg.ledger_group, cfg.call_log_group, cfg.runs_group}
    assert all(len(g.inserts) == 1 for g in fs.groups.values())  # one batch insert each
    for group in fs.groups.values():
        assert (group.inserts[0]["run_id"] == "test-run").all()
    ledger = fs.groups[cfg.ledger_group].inserts[0]
    assert written[cfg.ledger_group] == len(ledger) == 9 * CONFIG.features.horizon_h
    assert str(ledger["target_time"].dtype) == "datetime64[ns, UTC]"
    assert ledger.loc[ledger["metric"] == "wind_gust_kmh", "model_version"].eq(0).all()
    calls = fs.groups[cfg.call_log_group].inserts[0]
    assert set(calls["status"]) == {"failed", "fallback"}


def test_inserts_leave_materialization_to_the_hourly_schedule(features, models) -> None:
    """Starting the job on every insert took ~10 min each and timed the hourly run out."""
    from src.logging.writers import write_run

    ctx = _context(features, models, FakeClient(error=RuntimeError("down")))
    state = run_graph(ctx)
    fs = FakeFeatureStore()
    write_run(fs, state, ctx.llm.log)
    write_run(fs, state, ctx.llm.log)  # the next hour: the schedule is already in place
    cron = CONFIG.feature_store.log_materialization_cron
    for group in fs.groups.values():
        assert group.materialization_job.schedules == [cron]
        assert all(o["start_offline_materialization"] is False for o in group.options)
    # If the schedule cannot be set, the insert starts the job itself (old behaviour).
    failing = FakeFeatureStore(fail_schedule=True)
    write_run(failing, state, ctx.llm.log)
    assert all(g.options[0]["start_offline_materialization"] for g in failing.groups.values())


def test_stored_state_gives_alert_history_and_last_report(features, models) -> None:
    from src.agents.store import alert_history, last_report
    from src.logging.writers import run_row, state_from_row

    state = run_graph(_context(features, models, FakeClient(error=RuntimeError("down"))))
    restored = state_from_row(run_row(state).state_json)
    assert restored == state
    history = alert_history([restored])
    aqi = next(a for a in state.alerts if a.hazard == "aqi")
    assert history["aqi"].severity == aqi.severity and history["aqi"].issued_at == NOW
    report, issued = last_report([restored])
    assert report == state.report and issued == NOW
    # Fed back in an hour later, the same alert is not published again.
    later = run_graph(
        _context(
            features,
            models,
            FakeClient(error=RuntimeError("down")),
            history,
            NOW + timedelta(hours=1),
        )
    )
    assert next(a for a in later.alerts if a.hazard == "aqi").status == "ongoing"


def test_graph_runs_the_drift_agent_last(features, models) -> None:
    from src.agents.drift import DriftContext

    ctx = _context(features, models, FakeClient(error=RuntimeError("down")))
    ctx.drift = DriftContext(
        run_id="test-run",
        now=NOW,
        load_features=lambda start, end: features,
        load_ledger=lambda since: pd.DataFrame(),
        last_retrain=lambda: None,
        notifier=None,
    )
    state = run_graph(ctx)
    drift_actions = [a for a in state.actions if a.startswith("drift")]
    assert drift_actions and state.actions[-1] in drift_actions  # the last node to run
    assert not [e for e in state.errors if e.startswith("drift")]
    assert ctx.drift.events == []  # fixture models carry no PSI bins and nothing has matured
