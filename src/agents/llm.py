"""Every LLM call goes through :func:`call_llm` (spec §5).

Order: primary Groq model -> smaller Groq model -> fixed template. A reply is used only if
it parses and passes the grounding check (every number in it matches a number in the
facts). Each attempt is logged as an `agent_call_log` row with status ``ok``, ``failed``
(error or unparseable reply), ``rejected`` (grounding failed) or ``fallback`` (template
used), so an alert or report is always published and every failure is visible.
"""

from __future__ import annotations

import json
import logging
import re
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Generic, Literal, Protocol, TypeVar

from pydantic import BaseModel

from src.config import CONFIG, Secrets, get_secrets

logger = logging.getLogger(__name__)

T = TypeVar("T")
CallStatus = Literal["ok", "failed", "rejected", "fallback"]
TEMPLATE = "template"

# Pollutant and product names whose digits are not quantities.
_NAMES_WITH_DIGITS = re.compile(r"\b(?:PM\s?2\.5|PM\s?10|NO\s?2|SO\s?2|CO\s?2|O\s?3|N95)\b", re.I)
_NUMBER = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?")
_CLOCK = re.compile(r"\b(\d{1,2}):(\d{2})\b")
# Numbers allowed in any text: "24-hour" outlook and "3-hour" rain totals.
_ALWAYS_ALLOWED = (24.0, 3.0)


class CallRecord(BaseModel):
    """One row of `agent_call_log`."""

    call_id: str
    run_id: str
    created_at: datetime
    agent: str
    model: str
    prompt: str
    response: str
    latency_ms: int
    status: CallStatus
    error: str | None = None


class LlmClient(Protocol):
    """Anything that can complete a chat prompt (Groq in production, fakes in tests)."""

    def complete(self, model: str, system: str, user: str) -> str: ...


class GroqClient:
    """Groq chat completions in JSON mode. Created lazily so a missing key is a logged
    ``failed`` attempt, not a crash."""

    def __init__(self, secrets: Secrets | None = None) -> None:
        self._secrets = secrets
        self._client: Any = None

    def _get(self) -> Any:
        if self._client is None:
            from groq import Groq

            key = (self._secrets or get_secrets()).groq_api_key
            if key is None:
                raise RuntimeError("GROQ_API_KEY is not set")
            self._client = Groq(
                api_key=key.get_secret_value(),
                timeout=CONFIG.agents.llm_timeout_s,
                max_retries=0,  # the fallback chain is the retry
            )
        return self._client

    def complete(self, model: str, system: str, user: str) -> str:
        cfg = CONFIG.agents
        response = self._get().chat.completions.create(
            model=model,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            temperature=cfg.llm_temperature,
            max_tokens=cfg.llm_max_tokens,
            reasoning_effort=cfg.llm_reasoning_effort,
            response_format={"type": "json_object"},
        )
        return response.choices[0].message.content or ""


# --- grounding ---------------------------------------------------------------------------


def numbers_in(text: str) -> list[float]:
    """Quantities written in digits (pollutant names like PM2.5 are not quantities)."""
    return [float(m) for m in _NUMBER.findall(_NAMES_WITH_DIGITS.sub(" ", text))]


def allowed_numbers(facts: str) -> set[float]:
    """Numbers the LLM may use: those in the facts, clock hours also in 12-hour form."""
    allowed = set(numbers_in(facts)) | set(_ALWAYS_ALLOWED)
    for hour, _minute in _CLOCK.findall(facts):
        h = int(hour)
        allowed |= {float(h % 12 or 12)}
    return allowed


def ungrounded(texts: list[str], allowed: set[float]) -> list[float]:
    """Numbers in ``texts`` that are not within the tolerance of an allowed number."""
    tol = CONFIG.agents.grounding_tolerance
    return [
        n for text in texts for n in numbers_in(text) if not any(abs(n - a) <= tol for a in allowed)
    ]


# --- the call --------------------------------------------------------------------------


@dataclass
class LlmContext:
    """Per-run LLM settings and the call log every attempt is appended to."""

    run_id: str
    client: LlmClient
    models: tuple[str, ...] = (
        CONFIG.agents.groq_primary_model,
        CONFIG.agents.groq_fallback_model,
    )
    log: list[CallRecord] = field(default_factory=list)


@dataclass
class LlmResult(Generic[T]):  # noqa: UP046 - Python 3.11
    value: T
    source: str  # model id, or "template"


def parse_json_fields(raw: str, fields: tuple[str, ...]) -> dict[str, str]:
    """The JSON object in ``raw`` with every field present as non-empty text."""
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("reply is not a JSON object")
    missing = [f for f in fields if not isinstance(data.get(f), str) or not data[f].strip()]
    if missing:
        raise ValueError(f"reply is missing text fields: {missing}")
    return {f: " ".join(data[f].split()) for f in fields}


def call_llm(
    ctx: LlmContext,
    *,
    agent: str,
    system: str,
    user: str,
    facts: str,
    parse: Callable[[str], T],
    texts: Callable[[T], list[str]],
    template: Callable[[], T],
) -> LlmResult[T]:
    """Try each model, then the template; log every attempt. Never raises for LLM errors."""
    allowed = allowed_numbers(facts)

    def record(model: str, response: str, started: float, status: CallStatus, error: str | None):
        ctx.log.append(
            CallRecord(
                call_id=uuid.uuid4().hex,
                run_id=ctx.run_id,
                created_at=datetime.now(UTC),
                agent=agent,
                model=model,
                prompt=f"{system}\n\n{user}",
                response=response,
                latency_ms=round((time.perf_counter() - started) * 1000),
                status=status,
                error=error,
            )
        )
        level = logging.INFO if status in ("ok", "fallback") else logging.WARNING
        logger.log(level, "%s via %s: %s%s", agent, model, status, f" ({error})" if error else "")

    for model in ctx.models:
        started, raw = time.perf_counter(), ""
        try:
            raw = ctx.client.complete(model, system, user)
            value = parse(raw)
        except Exception as error:  # noqa: BLE001 - any failure moves to the next tier
            record(model, raw, started, "failed", f"{type(error).__name__}: {error}"[:500])
            continue
        bad = ungrounded(texts(value), allowed)
        if bad:
            record(model, raw, started, "rejected", f"numbers not in the facts: {bad[:10]}")
            continue
        record(model, raw, started, "ok", None)
        return LlmResult(value, model)

    started = time.perf_counter()
    value = template()
    record(TEMPLATE, json.dumps(texts(value), ensure_ascii=False), started, "fallback", None)
    return LlmResult(value, TEMPLATE)
