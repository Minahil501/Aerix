"""Print the agent-performance numbers used in REPORT.md, read from the live API.

Usage:
    uv run python scripts/report_stats.py [--api URL] [--days 30] > stats.md

Reads ``/system``, ``/agent-calls``, ``/alerts`` and ``/drift`` and writes a short
Markdown summary to stdout: run health, AI call outcomes and latency per agent,
published alerts by level and status, and drift events with retraining runs.
"""

from __future__ import annotations

import argparse
import logging
import statistics
import sys
from collections import Counter
from typing import Any

import requests

DEFAULT_API = "https://aerix-api-ndng.onrender.com"
TIMEOUT_S = 90  # the free API host can take up to a minute to wake up

logger = logging.getLogger(__name__)


def fetch(api: str, path: str, **params: Any) -> dict[str, Any]:
    """GET one API endpoint and return its JSON body."""
    response = requests.get(f"{api.rstrip('/')}{path}", params=params, timeout=TIMEOUT_S)
    response.raise_for_status()
    return response.json()


def _percentile(values: list[int], q: float) -> float:
    ordered = sorted(values)
    return float(ordered[min(len(ordered) - 1, round(q * (len(ordered) - 1)))])


def latency_lines(calls: list[dict[str, Any]]) -> list[str]:
    """Median and p90 latency of successful calls, per agent."""
    lines = []
    for agent in sorted({c["agent"] for c in calls}):
        ms = [c["latency_ms"] for c in calls if c["agent"] == agent and c["status"] == "ok"]
        if ms:
            lines.append(
                f"- {agent}: {len(ms)} ok, median {statistics.median(ms):.0f} ms, "
                f"p90 {_percentile(ms, 0.9):.0f} ms"
            )
    return lines


def build_report(api: str, days: int) -> str:
    """Collect every section and return the Markdown text."""
    system = fetch(api, "/system")
    calls = fetch(api, "/agent-calls", days=days)
    alerts = fetch(api, "/alerts", active="false", days=days)
    drift = fetch(api, "/drift", days=days)

    out = [f"# Aerix agent statistics (last {days} days)", ""]
    out.append(f"Read at {system['meta']['fetched_at']} from {api}.")
    out += [
        "",
        "## Runs",
        f"- Runs in the last 24 h: {system['runs_24h']} of {system['expected_runs_24h']}",
        f"- Data age: {system['data_age_h']:.1f} h",
        f"- Errors in the latest run: {len(system['latest_errors'])}",
    ]

    rows = calls["calls"]
    out += ["", "## AI calls", f"- Total attempts: {len(rows)}"]
    out += [f"- {status}: {n}" for status, n in calls["counts"].items()]
    by_model = Counter((c["agent"], c["model"], c["status"]) for c in rows)
    out += [f"- {a} / {m} / {s}: {n}" for (a, m, s), n in sorted(by_model.items())]
    out += latency_lines(rows)

    published = [a["alert"] for a in alerts["alerts"] if a["alert"].get("published")]
    out += ["", "## Alerts", f"- Published: {len(published)}"]
    levels = Counter(f"{a['hazard']} {a['level']}" for a in published)
    out += [f"- {k}: {n}" for k, n in sorted(levels.items())]
    statuses = Counter(a["status"] for a in published)
    out += [f"- status {k}: {n}" for k, n in sorted(statuses.items())]
    wording = Counter(a.get("wording_source") for a in published)
    out += [f"- worded by {k}: {n}" for k, n in sorted(wording.items(), key=str)]

    events = drift["events"]
    retrain_runs = sorted({e["run_id"] for e in events if e["action_taken"] == "retrain_triggered"})
    out += ["", "## Drift", f"- Events: {len(events)}"]
    out += [f"- {k}: {n}" for k, n in sorted(Counter(e["drift_type"] for e in events).items())]
    out += [f"- {k}: {n}" for k, n in sorted(Counter(e["action_taken"] for e in events).items())]
    out.append(f"- Retraining runs: {len(retrain_runs)} ({', '.join(retrain_runs) or 'none'})")
    scores = drift["latest_scores"]
    out += [f"- {k}: {v:.2f}" for k, v in sorted(scores.items(), key=lambda kv: -kv[1])]
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", default=DEFAULT_API, help="API base URL")
    parser.add_argument("--days", type=int, default=30, help="look-back window")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        sys.stdout.write(build_report(args.api, args.days))
    except requests.RequestException as exc:
        logger.error("API request failed: %s", exc)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
