"""Hourly ingestion entrypoint (``python -m src.ingestion.run``).

Re-fetches the last ``live_window_days`` so lags, rolling windows and imputation have
history, merges in the stored `weather_raw` rows (which hold the live-only AQICN and
OpenWeather current-weather values of earlier hours), then upserts the newest
``live_upsert_hours`` rows. Rows that have just turned 24h old get their targets filled in
this way, and missed runs are repaired by the next one.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from src.config import CONFIG
from src.ingestion import feature_store
from src.ingestion.fuse import merge_raw
from src.ingestion.pipeline import build, collect_raw, log_summary
from src.logging.setup import configure_logging, hourly_run_id

logger = logging.getLogger(__name__)


def main() -> None:
    """Run one ingestion cycle."""
    cfg = CONFIG.ingestion
    end = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    start = end - timedelta(days=cfg.live_window_days)
    configure_logging(hourly_run_id(end))

    fs = feature_store.get_feature_store()
    raw_fg = feature_store.raw_group(fs)
    raw = merge_raw(feature_store.read_since(raw_fg, start), collect_raw(start, end))
    features = build(raw)

    cutoff = end - timedelta(hours=cfg.live_upsert_hours - 1)
    raw = raw[raw["timestamp"] >= cutoff]
    features = features[features["timestamp"] >= cutoff]
    log_summary(raw, features)

    feature_store.upsert(raw_fg, raw)
    feature_store.upsert(feature_store.features_group(fs), features)
    logger.info("Ingestion done for %s.", end)


if __name__ == "__main__":
    main()
