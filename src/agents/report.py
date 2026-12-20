"""Weather Report Agent: one news-style report from the forecast and alerts (LLM).

Runs when an alert is new or got worse, and every day at 06:00 PKT (spec §5).
"""

from __future__ import annotations

from src.agents.llm import LlmContext, call_llm, parse_json_fields
from src.agents.state import AgentState, Report
from src.agents.templates import CITY, TZ, facts_text, report_facts, report_template
from src.config import CONFIG

SYSTEM = f"""You are the weather and air-quality reporter for a local news site in {CITY},
Pakistan. Write a short news-style report for the next 24 hours from the facts you are
given. Lead with any active alerts, then temperature, air quality, rain, UV and wind.
Use ONLY the facts. Every number you write must appear in the facts, written the same way
(you may round to a whole number). Do not add numbers, places or health statistics.
Reply with a JSON object with exactly these keys: "headline" (at most 12 words) and
"body" (90 to 160 words, two short paragraphs separated by a blank line, no markdown)."""


def report_reason(state: AgentState) -> str | None:
    """Why a report is due now, or None (spec: new alert OR 06:00 PKT)."""
    changed = [a for a in state.alerts if a.status in ("new", "escalated")]
    if changed:
        return "alert " + ", ".join(f"{a.hazard} {a.status}" for a in changed)
    if state.issued_at.astimezone(TZ).hour == CONFIG.agents.daily_report_hour_pkt:
        return "daily 06:00 PKT report"
    return None


def write_report(state: AgentState, reason: str, llm: LlmContext) -> Report:
    """The report, written by the LLM (or the template if every model tier fails)."""
    facts = facts_text(report_facts(state))

    def parse(raw: str) -> Report:
        fields = parse_json_fields(raw, ("headline", "body"))
        return Report(headline=fields["headline"], body=fields["body"], source="", reason=reason)

    result = call_llm(
        llm,
        agent="report",
        system=SYSTEM,
        user=f"FACTS:\n{facts}\n\nWrite the report.",
        facts=facts,
        parse=parse,
        texts=lambda r: [r.headline, r.body],
        template=lambda: report_template(state, reason),
    )
    return result.value.model_copy(update={"source": result.source})
