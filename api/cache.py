"""In-memory cache with stale-while-revalidate.

A value is fresh for ``ttl_s``. After that it is still returned at once, and one background
thread reloads it, so only the very first request for a key waits for Hopsworks. If a reload
fails, the old value is kept and the next request tries again.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, TypeVar

logger = logging.getLogger(__name__)
T = TypeVar("T")


@dataclass
class Entry:
    value: Any
    loaded_at: float  # time.monotonic()
    fetched_at: datetime
    refreshing: bool = False


class TtlCache:
    """Thread-safe cache keyed by string."""

    def __init__(self, ttl_s: float, clock: Callable[[], float] = time.monotonic) -> None:
        self.ttl_s = ttl_s
        self._clock = clock
        self._entries: dict[str, Entry] = {}
        self._lock = threading.Lock()
        self._key_locks: dict[str, threading.Lock] = {}
        self._pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="cache-refresh")

    def _key_lock(self, key: str) -> threading.Lock:
        with self._lock:
            return self._key_locks.setdefault(key, threading.Lock())

    def _store(self, key: str, value: Any) -> Entry:
        entry = Entry(value, self._clock(), datetime.now(UTC))
        with self._lock:
            self._entries[key] = entry
        return entry

    def _refresh(self, key: str, load: Callable[[], Any]) -> None:
        try:
            self._store(key, load())
        except Exception as error:  # noqa: BLE001 - keep serving the old value
            logger.warning("Refresh of %s failed (%s); keeping the cached value", key, error)
            with self._lock:
                if key in self._entries:
                    self._entries[key].refreshing = False

    def get(self, key: str, load: Callable[[], T]) -> tuple[T, datetime]:
        """The cached value and when it was fetched; loads (and may raise) only on a miss."""
        entry = self._entries.get(key)
        if entry is None:
            with self._key_lock(key):  # one load per key, other requests wait for it
                entry = self._entries.get(key) or self._store(key, load())
            return entry.value, entry.fetched_at
        if self._clock() - entry.loaded_at > self.ttl_s and not entry.refreshing:
            entry.refreshing = True
            self._pool.submit(self._refresh, key, load)
        return entry.value, entry.fetched_at

    def peek(self, key: str) -> Any | None:
        """The cached value without loading (None if absent)."""
        entry = self._entries.get(key)
        return None if entry is None else entry.value

    def keys(self) -> list[str]:
        with self._lock:
            return sorted(self._entries)
