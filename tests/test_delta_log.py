"""hsfs reads only the newest Delta commits after a write (one row took 652 s on 25 Dec)."""

from __future__ import annotations

import sys
import types

import pytest

hsfs_delta = pytest.importorskip("hsfs.core.delta_engine")


class FakeTable:
    calls: list[int | None] = []

    def __init__(self, path: str, storage_options: dict) -> None:
        self.path = path

    def history(self, limit: int | None = None):
        FakeTable.calls.append(limit)
        commits = [
            {"version": 12, "operation": "WRITE"},
            {"version": 11, "operation": "OPTIMIZE"},
            {"version": 10, "operation": "MERGE"},
        ]
        return iter(commits[:limit])


def test_history_is_read_with_a_limit(monkeypatch) -> None:
    from src import delta_log

    fake = types.ModuleType("deltalake")
    fake.DeltaTable = FakeTable
    monkeypatch.setitem(sys.modules, "deltalake", fake)
    engine = hsfs_delta.DeltaEngine
    monkeypatch.setattr(engine, "_get_last_commit_metadata", engine._get_last_commit_metadata)
    seen = {}
    monkeypatch.setattr(
        engine,
        "_get_delta_feature_group_commit",
        staticmethod(lambda newest, oldest: seen.update(newest=newest, oldest=oldest) or "commit"),
    )
    assert delta_log.limit_commit_history(limit=3)
    assert delta_log.limit_commit_history(limit=3)  # applying twice is harmless
    FakeTable.calls.clear()
    assert engine._get_last_commit_metadata(None, "hopsfs://table") == "commit"
    assert FakeTable.calls == [3]
    assert seen["newest"]["version"] == 12 and seen["oldest"]["version"] == 10
