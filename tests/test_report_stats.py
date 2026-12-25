"""The REPORT.md statistics script, on canned API answers (no network)."""

from __future__ import annotations

from typing import Any

import pytest

from scripts import report_stats

META = {"source": "hopsworks", "fetched_at": "2026-12-25T20:00:00Z", "note": None}

ANSWERS: dict[str, dict[str, Any]] = {
    "/system": {
        "meta": META,
        "runs_24h": 24,
        "expected_runs_24h": 24,
        "data_age_h": 1.04,
        "latest_errors": [],
    },
    "/agent-calls": {
        "meta": META,
        "counts": {"ok": 2, "failed": 1, "rejected": 0, "fallback": 1},
        "calls": [
            {"agent": "alert", "model": "big", "status": "ok", "latency_ms": 800},
            {"agent": "alert", "model": "big", "status": "ok", "latency_ms": 1000},
            {"agent": "report", "model": "big", "status": "failed", "latency_ms": 200},
            {"agent": "report", "model": "template", "status": "fallback", "latency_ms": 0},
        ],
    },
    "/alerts": {
        "meta": META,
        "alerts": [
            {"alert": {"hazard": "aqi", "level": "hazardous", "status": "new", "published": True,
                       "wording_source": "big"}},
            {"alert": {"hazard": "aqi", "level": "hazardous", "status": "ongoing",
                       "published": False, "wording_source": "big"}},
        ],
    },
    "/drift": {
        "meta": META,
        "latest_scores": {"psi_no2": 3.1, "mae_ratio_aqi": 2.6},
        "events": [
            {"run_id": "r1", "drift_type": "data", "action_taken": "retrain_triggered"},
            {"run_id": "r1", "drift_type": "data", "action_taken": "retrain_triggered"},
            {"run_id": "r2", "drift_type": "model", "action_taken": "logged"},
        ],
    },
}  # fmt: skip


@pytest.fixture
def canned(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(report_stats, "fetch", lambda api, path, **params: ANSWERS[path])


@pytest.mark.usefixtures("canned")
def test_report_counts_published_alerts_and_retraining_runs() -> None:
    text = report_stats.build_report("http://api", days=30)

    assert "- Runs in the last 24 h: 24 of 24" in text
    assert "- Published: 1" in text  # the ongoing, unpublished copy is not counted
    assert "- Retraining runs: 1 (r1)" in text  # two rows, one run
    assert "- alert: 2 ok, median 900 ms" in text
    assert "- fallback: 1" in text
    assert text.index("psi_no2") < text.index("mae_ratio_aqi")  # highest score first
