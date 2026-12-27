"""Where the API's data comes from: Hopsworks, the published ``latest.json`` and bundled files.

* :class:`HopsworksReader`: one login per process (on first use); every read has a timeout.
* :func:`load_latest_json`: the snapshot each hourly run publishes to the ``data`` branch,
  then the local ``artifacts/latest.json``. Used when Hopsworks is down or not configured.
* :class:`Bundled`: files shipped in the image (model comparison, SHAP, EDA charts).
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol, TypeVar

import pandas as pd
import requests

from src import hopsworks_client
from src.agents.state import SERIES, AgentState, LatestSnapshot
from src.config import CONFIG

logger = logging.getLogger(__name__)
T = TypeVar("T")
ARTIFACTS = Path(__file__).resolve().parents[1] / "artifacts"
_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="hopsworks")
TARGETS: tuple[str, ...] = tuple(SERIES)  # model targets, in registry order


class Reader(Protocol):
    """Reads the API needs (Hopsworks in production, fakes in tests)."""

    def runs(self, since: datetime) -> list[AgentState]: ...

    def ledger(self, since: datetime) -> pd.DataFrame: ...

    def actuals(self, since: datetime) -> pd.DataFrame: ...

    def drift_events(self, since: datetime) -> pd.DataFrame: ...

    def calls(self, since: datetime) -> pd.DataFrame: ...

    def registry(self) -> dict[str, list[dict[str, Any]]]: ...


def _naive_utc(moment: datetime) -> datetime:
    return moment.astimezone(UTC).replace(tzinfo=None)


def with_timeout(fn: Callable[[], T], seconds: float) -> T:
    """Run ``fn`` in a worker thread; raise ``TimeoutError`` if it takes longer than ``seconds``."""
    return _POOL.submit(fn).result(timeout=seconds)


class HopsworksReader:
    """Read-only access to the feature groups and model registry."""

    def __init__(self, timeout_s: float = CONFIG.api.hopsworks_timeout_s) -> None:
        self.timeout_s = timeout_s
        self._project: Any | None = None
        self._lock = threading.Lock()

    def _login(self) -> Any:
        with self._lock:
            if self._project is None:
                self._project = hopsworks_client.login()
            return self._project

    def _read(self, name: str, column: str, since: datetime) -> pd.DataFrame:
        def read() -> pd.DataFrame:
            fs = self._login().get_feature_store()
            try:
                group = fs.get_feature_group(name, CONFIG.feature_store.group_version)
            except Exception:  # noqa: BLE001 - the group does not exist before its first write
                return pd.DataFrame()
            if group is None:
                return pd.DataFrame()
            return group.filter(getattr(group, column) >= _naive_utc(since)).read()

        frame = with_timeout(read, self.timeout_s)
        logger.info("Read %s rows from %s since %s", len(frame), name, f"{since:%Y-%m-%d %H:%M}")
        return frame

    def runs(self, since: datetime) -> list[AgentState]:
        frame = self._read(CONFIG.feature_store.runs_group, "issued_at", since)
        if frame.empty:
            return []
        frame = frame.sort_values("issued_at")
        return [AgentState.model_validate_json(text) for text in frame["state_json"]]

    def ledger(self, since: datetime) -> pd.DataFrame:
        return self._read(CONFIG.feature_store.ledger_group, "issued_at", since)

    def actuals(self, since: datetime) -> pd.DataFrame:
        return self._read(CONFIG.feature_store.features_group, "timestamp", since)

    def drift_events(self, since: datetime) -> pd.DataFrame:
        return self._read(CONFIG.feature_store.drift_log_group, "detected_at", since)

    def calls(self, since: datetime) -> pd.DataFrame:
        return self._read(CONFIG.feature_store.call_log_group, "created_at", since)

    def registry(self) -> dict[str, list[dict[str, Any]]]:
        """Registered versions and their metrics, per target."""

        def read() -> dict[str, list[dict[str, Any]]]:
            registry = self._login().get_model_registry()
            prefix = CONFIG.training.registry_prefix
            found: dict[str, list[dict[str, Any]]] = {}
            for target in TARGETS:
                try:
                    models = registry.get_models(f"{prefix}{target}") or []
                except Exception:  # noqa: BLE001 - not registered yet
                    models = []
                found[target] = sorted(
                    (
                        {
                            "version": int(m.version),
                            "metrics": dict(m.training_metrics or {}),
                            "description": m.description,
                        }
                        for m in models
                    ),
                    key=lambda v: v["version"],
                )
            return found

        return with_timeout(read, self.timeout_s)


def load_latest_json(
    url: str = CONFIG.api.latest_json_url, local: Path = ARTIFACTS / "latest.json"
) -> LatestSnapshot:
    """The newest published snapshot: the ``data`` branch first, then the local file."""
    try:
        response = requests.get(url, timeout=CONFIG.api.latest_json_timeout_s)
        response.raise_for_status()
        return LatestSnapshot.model_validate_json(response.text)
    except Exception as error:  # noqa: BLE001 - try the local copy next
        logger.warning("latest.json from %s unavailable (%s)", url, error)
    if local.exists():
        return LatestSnapshot.model_validate_json(local.read_text(encoding="utf-8"))
    raise RuntimeError("no latest.json available (data branch and local file both missing)")


class Bundled:
    """Training results, SHAP explanations and EDA charts.

    With ``remote`` set (the ``training`` branch that every successful training run
    publishes), the comparison and SHAP files are read from there and kept for
    ``ttl_s``; if GitHub can't be reached, the copies shipped with the API are used.
    EDA charts are always the shipped copies: they are a fixed analysis of the history.
    """

    def __init__(
        self,
        root: Path = ARTIFACTS,
        remote: str | None = None,
        ttl_s: float = CONFIG.api.cache_ttl_s,
        timeout_s: float = CONFIG.api.training_results_timeout_s,
    ) -> None:
        self.root = root
        self.remote = remote.rstrip("/") if remote else None
        self.ttl_s = ttl_s
        self.timeout_s = timeout_s
        self._fetched: dict[str, tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def _json(self, path: Path) -> Any:
        return json.loads(path.read_text(encoding="utf-8"))

    def _remote(self, relative: str) -> Any | None:
        """The published copy of ``relative``, or None (not configured, missing or unreachable)."""
        if self.remote is None:
            return None
        now = time.monotonic()
        with self._lock:
            hit = self._fetched.get(relative)
        if hit is not None and now - hit[0] < self.ttl_s:
            return hit[1]
        try:
            response = requests.get(f"{self.remote}/{relative}", timeout=self.timeout_s)
            data = response.json() if response.status_code == 200 else None
        except (requests.RequestException, ValueError) as error:
            logger.warning("Training results %s unavailable: %s", relative, error)
            data = None
        # A miss is remembered too, so an outage costs one request per TTL, not one per call.
        with self._lock:
            self._fetched[relative] = (now, data)
        return data

    def _file(self, relative: str) -> Any | None:
        published = self._remote(relative)
        if published is not None:
            return published
        path = self.root / relative
        return self._json(path) if path.exists() else None

    def comparison(self) -> dict[str, Any] | None:
        return self._file("model_comparison.json")

    def shap(self, target: str) -> dict[str, Any] | None:
        return self._file(f"shap/{target}.json")

    def eda_names(self) -> list[str]:
        return sorted(p.stem for p in (self.root / "eda").glob("*.json"))

    def eda(self, name: str) -> Any | None:
        if name not in self.eda_names():  # only listed names: no path tricks
            return None
        return self._json(self.root / "eda" / f"{name}.json")
