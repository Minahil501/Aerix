"""Alert Agent: fixed rules in code decide hazards; the LLM only writes the wording.

Rules (thresholds in ``CONFIG.alerts``) run on the 24h forecast:

* AQI (US EPA): >= 101 sensitive groups, >= 151 everyone, >= 301 hazardous.
* UV (WHO): >= 6 sensitive groups, >= 8 everyone, >= 11 extreme.
* Heat: >= 38 °C sensitive groups, >= 42 °C everyone. Cold: <= 4 °C everyone.
* Humid heat: NOAA heat index >= 41 °C (replaces the humidity rule, see decisions.md).
* Rain: >= 10 mm in 3h, or rain chance >= 80% with >= 7 mm in 3h.
* Wind: gusts >= 40 km/h (Open-Meteo's gust forecast).

Publishing cadence: an alert is published when it is new or gets worse; while it stays at
the same level it is re-published as a reminder every ``reminder_interval_h`` hours. In
between it stays listed as an active, ``ongoing`` alert. An ongoing alert keeps its last
wording only while the facts behind it (level, peak, time window) are unchanged; when the
forecast moves, it is re-worded (not re-published), so its message never shows old numbers.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from src.agents.llm import LlmContext, call_llm, parse_json_fields
from src.agents.state import AUDIENCES, Alert, AlertMessages, MetricForecast
from src.agents.templates import CITY, alert_facts, alert_template, facts_text
from src.config import CONFIG

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Level:
    threshold: float
    level: str
    label: str
    severity: int
    audience: str  # "sensitive_groups" or "everyone"


@dataclass
class PastAlert:
    """The last *published* alert of a hazard (from earlier runs), with its newest wording.

    ``severity``, ``issued_at`` and ``first_issued_at`` come from the last publication; the
    wording fields come from the newest run that worded the hazard (ongoing alerts are
    re-worded when their facts change). ``wording_facts`` are the facts that wording states.
    """

    severity: int
    issued_at: datetime
    first_issued_at: datetime
    messages: AlertMessages | None
    wording_source: str | None
    wording_facts: dict[str, str] | None = None


def _levels() -> dict[str, list[Level]]:
    a = CONFIG.alerts
    return {
        "aqi": [
            Level(
                a.aqi.sensitive,
                "unhealthy_sensitive",
                "Unhealthy for sensitive groups",
                1,
                "sensitive_groups",
            ),
            Level(a.aqi.everyone, "unhealthy", "Unhealthy", 2, "everyone"),
            Level(a.aqi.hazardous, "hazardous", "Hazardous", 3, "everyone"),
        ],
        "uv": [
            Level(a.uv.sensitive, "high", "High", 1, "sensitive_groups"),
            Level(a.uv.everyone, "very_high", "Very high", 2, "everyone"),
            Level(a.uv.extreme, "extreme", "Extreme", 3, "everyone"),
        ],
        "heat": [
            Level(a.temperature.sensitive_heat, "hot", "Hot weather", 1, "sensitive_groups"),
            Level(a.temperature.heat, "extreme_heat", "Extreme heat", 2, "everyone"),
        ],
        "cold": [Level(a.temperature.cold, "cold", "Cold weather", 1, "everyone")],
        "heat_index": [Level(a.heat_index.danger_c, "danger", "Dangerous", 1, "everyone")],
        "wind_gust": [Level(a.wind.gust_kmh, "strong_gusts", "Strong", 1, "everyone")],
    }


# --- rules -------------------------------------------------------------------------------


def heat_index_c(temperature_c: np.ndarray, humidity_pct: np.ndarray) -> np.ndarray:
    """NOAA heat index (Rothfusz regression with NOAA's adjustments), in °C."""
    t = np.asarray(temperature_c, float) * 9 / 5 + 32
    rh = np.asarray(humidity_pct, float)
    simple = 0.5 * (t + 61.0 + (t - 68.0) * 1.2 + rh * 0.094)
    full = (
        -42.379
        + 2.04901523 * t
        + 10.14333127 * rh
        - 0.22475541 * t * rh
        - 0.00683783 * t**2
        - 0.05481717 * rh**2
        + 0.00122874 * t**2 * rh
        + 0.00085282 * t * rh**2
        - 0.00000199 * t**2 * rh**2
    )
    dry = (rh < 13) & (t >= 80) & (t <= 112)
    full = np.where(
        dry, full - (13 - rh) / 4 * np.sqrt(np.clip(17 - abs(t - 95), 0, None) / 17), full
    )
    humid = (rh > 85) & (t >= 80) & (t <= 87)
    full = np.where(humid, full + (rh - 85) / 10 * (87 - t) / 5, full)
    hi = np.where((simple + t) / 2 >= 80, full, simple)
    return (hi - 32) * 5 / 9


def _series(forecast: MetricForecast | None) -> pd.Series:
    if forecast is None:
        return pd.Series(dtype=float)
    return pd.Series(
        [p.value for p in forecast.points],
        index=pd.DatetimeIndex([p.target_time for p in forecast.points]),
    )


def _alert(
    hazard: str,
    metric: str,
    unit: str,
    values: pd.Series,
    severity: pd.Series,
    levels: list[Level],
    comparison: str = ">=",
) -> Alert | None:
    """The alert for the worst level reached (``severity`` per hour, 0 = none)."""
    if values.empty or severity.max() <= 0:
        return None
    worst = int(severity.max())
    level = next(lv for lv in levels if lv.severity == worst)
    at_level = severity.index[severity >= worst]
    peak_time = values.idxmax() if comparison == ">=" else values.idxmin()
    return Alert(
        hazard=hazard,
        level=level.level,
        label=level.label,
        severity=worst,
        audience=level.audience,  # type: ignore[arg-type]
        metric=metric,
        unit=unit,
        threshold=level.threshold,
        comparison=comparison,  # type: ignore[arg-type]
        peak_value=round(float(values[peak_time]), 2),
        peak_time=peak_time.to_pydatetime(),
        start_time=at_level.min().to_pydatetime(),
        end_time=at_level.max().to_pydatetime(),
    )


def _graded(values: pd.Series, levels: list[Level], comparison: str = ">=") -> pd.Series:
    severity = pd.Series(0, index=values.index)
    for lv in levels:
        hit = values >= lv.threshold if comparison == ">=" else values <= lv.threshold
        severity[hit] = np.maximum(severity[hit], lv.severity)
    return severity


def find_hazards(forecast: dict[str, MetricForecast]) -> list[Alert]:
    """Apply every rule to the forecast; one alert per hazard at its worst level."""
    levels = _levels()
    found: list[Alert | None] = []
    for hazard, key, unit in (("aqi", "aqi", "US AQI"), ("uv", "uv_index", "UV index")):
        values = _series(forecast.get(key))
        found.append(
            _alert(hazard, key, unit, values, _graded(values, levels[hazard]), levels[hazard])
        )

    temperature = _series(forecast.get("temperature_c"))
    found.append(
        _alert(
            "heat",
            "temperature_c",
            "°C",
            temperature,
            _graded(temperature, levels["heat"]),
            levels["heat"],
        )
    )
    found.append(
        _alert(
            "cold",
            "temperature_c",
            "°C",
            temperature,
            _graded(temperature, levels["cold"], "<="),
            levels["cold"],
            "<=",
        )
    )

    humidity = _series(forecast.get("humidity_pct"))
    both = temperature.index.intersection(humidity.index)
    if len(both):
        hi = pd.Series(heat_index_c(temperature[both], humidity[both]), index=both).round(1)
        found.append(
            _alert(
                "heat_index",
                "heat_index_c",
                "°C",
                hi,
                _graded(hi, levels["heat_index"]),
                levels["heat_index"],
            )
        )

    found.append(_rain_alert(forecast))
    gusts = _series(forecast.get("wind_gust_kmh"))
    found.append(
        _alert(
            "wind_gust",
            "wind_gust_kmh",
            "km/h",
            gusts,
            _graded(gusts, levels["wind_gust"]),
            levels["wind_gust"],
        )
    )
    return [a for a in found if a is not None]


def _rain_alert(forecast: dict[str, MetricForecast]) -> Alert | None:
    """Heavy rain (>= 10 mm in 3h) or likely heavy rain (chance >= 80% and >= 7 mm in 3h)."""
    p = CONFIG.alerts.precipitation
    amount = _series(forecast.get("precipitation_mm"))
    if amount.empty:
        return None
    total_3h = amount.rolling(3, min_periods=1).sum().round(1)
    chance = _series(forecast.get("rain_probability_pct")).reindex(total_3h.index)
    levels = [
        Level(p.high_prob_min_3h_mm, "heavy_rain_likely", "Likely", 1, "everyone"),
        Level(p.heavy_3h_mm, "heavy_rain", "Heavy", 2, "everyone"),
    ]
    severity = pd.Series(0, index=total_3h.index)
    severity[(chance >= p.high_prob_pct) & (total_3h >= p.high_prob_min_3h_mm)] = 1
    severity[total_3h >= p.heavy_3h_mm] = 2
    return _alert("rain", "precipitation_3h_mm", "mm", total_3h, severity, levels)


# --- publishing cadence --------------------------------------------------------------------


def decide_status(alert: Alert, previous: PastAlert | None, now: datetime) -> Alert:
    """Set status/published from the last published alert of the same hazard."""
    reminder = timedelta(hours=CONFIG.agents.reminder_interval_h)
    if previous is None:
        status, first = "new", now
    elif alert.severity > previous.severity:
        status, first = "escalated", previous.first_issued_at
    elif now - previous.issued_at >= reminder:
        status, first = "reminder", previous.first_issued_at
    else:
        status, first = "ongoing", previous.first_issued_at
    update = {"status": status, "published": status != "ongoing", "first_issued_at": first}
    if status == "ongoing":
        unchanged = (
            previous is not None
            and previous.messages is not None
            and previous.wording_facts == alert_facts(alert)
        )
        if unchanged:
            update |= {"messages": previous.messages, "wording_source": previous.wording_source}
        else:  # the peak, window or level moved: re-worded by run_alerts
            update |= {"messages": None, "wording_source": None}
    return alert.model_copy(update=update)


# --- wording -------------------------------------------------------------------------------

SYSTEM = f"""You write public weather and air-quality alerts for {CITY}, Pakistan.
Write plain, calm English that anyone can follow. Use ONLY the facts you are given.
Every number you write must appear in the facts, written the same way (you may round to a
whole number). Do not add numbers, times, places or health statistics of your own.
Reply with a JSON object with exactly these keys: "public", "sensitive_groups",
"outdoor_workers". Each value is two or three sentences (at most 60 words) for that
audience: what is expected, when, and what to do."""


def word_alert(alert: Alert, llm: LlmContext) -> Alert:
    """LLM wording for one alert (template if every model tier fails)."""
    facts = facts_text(alert_facts(alert))
    result = call_llm(
        llm,
        agent="alert",
        system=SYSTEM,
        user=f"FACTS:\n{facts}\n\nWrite the alert for the three audiences.",
        facts=facts,
        parse=lambda raw: AlertMessages(**parse_json_fields(raw, AUDIENCES)),
        texts=lambda m: [m.public, m.sensitive_groups, m.outdoor_workers],
        template=lambda: alert_template(alert),
    )
    return alert.model_copy(update={"messages": result.value, "wording_source": result.source})


def run_alerts(
    forecast: dict[str, MetricForecast],
    history: dict[str, PastAlert],
    now: datetime,
    llm: LlmContext,
) -> tuple[list[Alert], list[str]]:
    """Rules -> cadence -> wording. Returns the active alerts and a log of what happened."""
    alerts, actions = [], []
    for found in find_hazards(forecast):
        alert = decide_status(found, history.get(found.hazard), now)
        reworded = not alert.published and alert.messages is None
        if alert.published or reworded:
            alert = word_alert(alert, llm)
        alerts.append(alert)
        note = ""
        if alert.published:
            note = f" (wording: {alert.wording_source})"
        elif reworded:
            note = f" (forecast changed, re-worded: {alert.wording_source})"
        actions.append(f"alert {alert.hazard} {alert.level}: {alert.status}{note}")
    if not alerts:
        actions.append("alerts: no hazard in the next 24h")
    return alerts, actions
