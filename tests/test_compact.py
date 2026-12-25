"""Daily Delta compaction: every group is compacted, and one failure does not stop the rest."""

from __future__ import annotations

from src.compact import compact, group_names
from src.config import CONFIG


class FakeGroup:
    def __init__(self, fail: bool = False) -> None:
        self.fail, self.optimized, self.vacuumed = fail, False, False

    def delta_optimize(self) -> dict:
        if self.fail:
            raise RuntimeError("commit conflict")
        self.optimized = True
        return {"numFilesRemoved": 150, "numFilesAdded": 1}

    def delta_vacuum(self) -> None:
        self.vacuumed = True


class FakeStore:
    def __init__(self, groups: dict[str, FakeGroup]) -> None:
        self.groups = groups

    def get_feature_group(self, name: str, version: int) -> FakeGroup | None:
        return self.groups.get(name)


def test_every_pipeline_group_is_compacted() -> None:
    cfg = CONFIG.feature_store
    assert set(group_names()) == {
        cfg.raw_group,
        cfg.features_group,
        cfg.ledger_group,
        cfg.call_log_group,
        cfg.drift_log_group,
        cfg.runs_group,
    }


def test_a_failing_group_is_skipped_and_the_rest_compacted() -> None:
    groups = {"a": FakeGroup(fail=True), "b": FakeGroup()}
    bounded: list[FakeGroup] = []
    outcome = compact(FakeStore(groups), ["a", "b", "missing"], bound=bounded.append)
    assert outcome["a"].startswith("failed")
    assert outcome["b"].startswith("150 files -> 1")
    assert outcome["missing"] == "not found"
    assert groups["b"].optimized and groups["b"].vacuumed and not groups["a"].vacuumed
    assert bounded == [groups["a"], groups["b"]]  # the log is bounded before compaction
