"""Facts and fixed-wording templates for alerts and the weather report.

The same formatted facts go into the LLM prompts and into these templates, so a template is
always grounded (every number in it comes from the facts) and can be published whenever the
LLM tiers fail or are rejected.
"""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from src.agents.state import AgentState, Alert, AlertMessages, MetricForecast, Report
from src.config import CONFIG

TZ = ZoneInfo(CONFIG.city.timezone)
CITY = CONFIG.city.name

HAZARD_NAMES: dict[str, str] = {
    "aqi": "air pollution",
    "uv": "UV radiation",
    "heat": "heat",
    "cold": "cold",
    "heat_index": "humid heat",
    "rain": "heavy rain",
    "wind_gust": "strong wind gusts",
}

# Advice per hazard and audience. No digits here: every number must come from the facts.
ADVICE: dict[str, dict[str, str]] = {
    "aqi": {
        "public": "Limit long or hard outdoor activity and keep windows closed while it lasts.",
        "sensitive_groups": (
            "Children, older adults and people with asthma, heart or lung disease should stay "
            "indoors where possible and wear a well-fitting mask outside."
        ),
        "outdoor_workers": (
            "Wear a well-fitting mask, take regular breaks indoors, and employers should cut "
            "back heavy outdoor work."
        ),
    },
    "uv": {
        "public": "Seek shade around midday, cover up and use high-SPF sunscreen.",
        "sensitive_groups": (
            "Children and people with fair or sensitive skin should avoid direct sun around "
            "midday and wear a hat and sunglasses."
        ),
        "outdoor_workers": (
            "Wear long sleeves, a wide-brimmed hat and sunscreen, and take breaks in the shade."
        ),
    },
    "heat": {
        "public": "Drink water often, stay in the shade and avoid the hottest afternoon hours.",
        "sensitive_groups": (
            "Older adults, young children and people with chronic illness should stay in a "
            "cool place and check in on each other."
        ),
        "outdoor_workers": (
            "Drink water every hour, rest in the shade and move heavy work to early morning "
            "or evening."
        ),
    },
    "cold": {
        "public": "Dress in warm layers and keep heaters ventilated; never burn fuel indoors.",
        "sensitive_groups": (
            "Older adults, infants and people with heart or lung conditions should stay warm "
            "indoors, especially at night and early morning."
        ),
        "outdoor_workers": "Wear warm layers, cover hands and head, and take warm breaks.",
    },
    "heat_index": {
        "public": (
            "Humidity makes it feel hotter than the thermometer shows: drink water and rest "
            "in the shade."
        ),
        "sensitive_groups": (
            "Older adults, young children and people with heart conditions should stay in a "
            "cool, airy place and avoid exertion."
        ),
        "outdoor_workers": (
            "Drink water often, take long shaded breaks and watch for dizziness or cramps."
        ),
    },
    "rain": {
        "public": (
            "Avoid underpasses and flooded roads, and keep away from fallen wires and open drains."
        ),
        "sensitive_groups": (
            "Plan trips ahead and avoid travel during the heaviest rain if you can."
        ),
        "outdoor_workers": (
            "Stop work near electrical lines and open trenches during heavy rain, and secure "
            "equipment."
        ),
    },
    "wind_gust": {
        "public": "Secure loose objects and keep away from billboards, weak walls and trees.",
        "sensitive_groups": (
            "Stay indoors during the strongest gusts; dust may also irritate the airways."
        ),
        "outdoor_workers": (
            "Stop work at height and on scaffolding during gusts, and tie down materials."
        ),
    },
}


# --- formatting --------------------------------------------------------------------------


def fmt_value(value: float, unit: str) -> str:
    """A value as it is shown everywhere (prompts, templates, dashboard)."""
    text = f"{value:.1f}" if unit in ("°C", "mm", "UV index") else f"{value:.0f}"
    if unit == "US AQI":
        return f"AQI {text}"
    if unit == "UV index":
        return f"UV index {text}"
    sep = "" if unit in ("%", "°") else " "
    return f"{text}{sep}{unit}"


def fmt_time(moment: datetime) -> str:
    """'14:00 PKT on 21 Dec'."""
    local = moment.astimezone(TZ)
    return f"{local:%H:%M} PKT on {local.day} {local:%b}"


def aqi_category(aqi: float) -> str:
    """US EPA AQI category name."""
    for limit, name in (
        (50, "Good"),
        (100, "Moderate"),
        (150, "Unhealthy for sensitive groups"),
        (200, "Unhealthy"),
        (300, "Very unhealthy"),
    ):
        if aqi <= limit:
            return name
    return "Hazardous"


def compass(degrees: float) -> str:
    """Eight-point compass direction the wind blows from."""
    names = ("north", "north-east", "east", "south-east", "south", "south-west", "west")
    names += ("north-west",)
    return names[int((degrees % 360 + 22.5) // 45) % 8]


def facts_text(facts: dict[str, str]) -> str:
    """Facts as the bullet list given to the LLM."""
    return "\n".join(f"- {key}: {value}" for key, value in facts.items())


# --- alerts ------------------------------------------------------------------------------


def alert_facts(alert: Alert) -> dict[str, str]:
    """Everything the wording of one alert may state."""
    word = "at or above" if alert.comparison == ">=" else "at or below"
    peak = f"{fmt_value(alert.peak_value, alert.unit)} at {fmt_time(alert.peak_time)}"
    return {
        "city": CITY,
        "hazard": HAZARD_NAMES[alert.hazard],
        "level": alert.label,
        "who is affected most": (
            "sensitive groups" if alert.audience == "sensitive_groups" else "everyone"
        ),
        "alert threshold": f"{word} {fmt_value(alert.threshold, alert.unit)}",
        "forecast peak": peak,
        "first hour at this level": fmt_time(alert.start_time),
        "last hour at this level": fmt_time(alert.end_time),
    }


def alert_template(alert: Alert) -> AlertMessages:
    """Fixed wording for one alert (the last fallback tier)."""
    f = alert_facts(alert)
    advice = ADVICE[alert.hazard]
    first, last = f["first hour at this level"], f["last hour at this level"]
    when = f"at {first}" if first == last else f"at times between {first} and {last}"
    head = f"{f['level']} {f['hazard']} expected in {CITY} {when}, peaking at {f['forecast peak']}."
    return AlertMessages(
        public=f"{head} {advice['public']}",
        sensitive_groups=f"{head} {advice['sensitive_groups']}",
        outdoor_workers=f"{head} {advice['outdoor_workers']}",
    )


# --- report ------------------------------------------------------------------------------

REPORT_METRICS: tuple[str, ...] = (
    "temperature_c",
    "aqi",
    "rain_probability_pct",
    "precipitation_mm",
    "humidity_pct",
    "uv_index",
    "wind_speed_kmh",
    "wind_gust_kmh",
)


def _range(series: MetricForecast) -> tuple[str, str]:
    low = min(series.points, key=lambda p: p.value)
    high = max(series.points, key=lambda p: p.value)
    return (
        f"{fmt_value(low.value, series.unit)} at {fmt_time(low.target_time)}",
        f"{fmt_value(high.value, series.unit)} at {fmt_time(high.target_time)}",
    )


def report_facts(state: AgentState) -> dict[str, str]:
    """Everything the weather report may state."""
    facts = {"city": CITY, "issued": fmt_time(state.issued_at)}
    now = state.features_snapshot
    if now.get("temperature_c") is not None:
        facts["temperature now"] = fmt_value(now["temperature_c"], "°C")
    if now.get("aqi") is not None:
        facts["AQI now"] = f"{fmt_value(now['aqi'], 'US AQI')} ({aqi_category(now['aqi'])})"
    for name in REPORT_METRICS:
        series = state.forecast.get(name)
        if series is None or not series.points:
            continue
        low, high = _range(series)
        facts[f"{series.label} next 24h lowest"] = low
        facts[f"{series.label} next 24h highest"] = high
        if name == "aqi":
            peak = max(p.value for p in series.points)
            facts["AQI next 24h worst category"] = aqi_category(peak)
    direction = state.forecast.get("wind_direction_deg")
    if direction is not None and direction.points:
        facts["main wind direction (from)"] = compass(
            direction.points[len(direction.points) // 2].value
        )
    for i, alert in enumerate(state.alerts, 1):
        facts[f"alert {i}"] = (
            f"{alert.label} {HAZARD_NAMES[alert.hazard]}, peak "
            f"{fmt_value(alert.peak_value, alert.unit)} at {fmt_time(alert.peak_time)}"
        )
    if not state.alerts:
        facts["alerts"] = "none"
    return facts


def report_template(state: AgentState, reason: str) -> Report:
    """Fixed-wording news report built only from :func:`report_facts`."""
    f = report_facts(state)
    temp_low = f.get("Temperature next 24h lowest")
    temp_high = f.get("Temperature next 24h highest")
    worst = f.get("AQI next 24h worst category")
    if state.alerts:
        top = max(state.alerts, key=lambda a: (a.audience == "everyone", a.severity))
        headline = f"{top.label} {HAZARD_NAMES[top.hazard]} expected in {CITY}"
    elif worst:
        headline = f"{CITY} forecast: air quality {worst.lower()} over the next day"
    else:
        headline = f"{CITY} weather for the next 24 hours"
    parts = [f"{CITY} weather update, issued {f['issued']}."]
    if temp_low and temp_high:
        parts.append(f"Temperatures range from {temp_low} to {temp_high}.")
    if "AQI next 24h highest" in f:
        now_text = f"Air quality is {f['AQI now']} now. " if "AQI now" in f else ""
        parts.append(
            f"{now_text}Over the next 24 hours it ranges from {f['AQI next 24h lowest']} to "
            f"{f['AQI next 24h highest']} ({worst} at worst)."
        )
    if "Rain chance next 24h highest" in f:
        parts.append(f"The chance of rain peaks at {f['Rain chance next 24h highest']}.")
    if "UV index next 24h highest" in f:
        parts.append(f"UV is highest at {f['UV index next 24h highest']}.")
    if "Wind speed next 24h highest" in f:
        wind = f"Winds reach {f['Wind speed next 24h highest']}"
        if "Wind gusts next 24h highest" in f:
            wind += f", with gusts up to {f['Wind gusts next 24h highest']}"
        parts.append(wind + ".")
    if state.alerts:
        parts.append(
            "Active alerts: "
            + "; ".join(f[f"alert {i}"] for i in range(1, len(state.alerts) + 1))
            + "."
        )
    else:
        parts.append("No weather or air quality alerts are in force.")
    return Report(headline=headline, body=" ".join(parts), source="template", reason=reason)
