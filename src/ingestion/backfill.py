"""Backfill history into Hopsworks (``python -m src.ingestion.backfill [--days N] [--dry-run]``).

Fetches ``backfill_days`` of hourly data up to the current hour, builds features over the
whole range at once, and upserts both feature groups. ``--dry-run`` skips Hopsworks and
writes the frames to ``artifacts/`` for inspection.
"""

from __future__ import annotations

import argparse
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path

from src.config import CONFIG
from src.ingestion import feature_store
from src.ingestion.fuse import merge_raw
from src.ingestion.pipeline import build, collect_raw, log_summary
from src.logging.setup import configure_logging, hourly_run_id

logger = logging.getLogger(__name__)


def main(argv: list[str] | None = None) -> None:
    """Run the backfill."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=CONFIG.ingestion.backfill_days)
    parser.add_argument("--dry-run", action="store_true", help="skip Hopsworks, save CSVs")
    args = parser.parse_args(argv)
    end = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    configure_logging(f"backfill-{hourly_run_id(end)}")

    start = end - timedelta(days=args.days)
    logger.info("Backfilling %s -> %s (%s days)", start, end, args.days)

    raw = collect_raw(start, end)

    if args.dry_run:
        features = build(raw)
        log_summary(raw, features)
        out = Path("artifacts")
        raw.to_csv(out / "backfill_raw.csv", index=False)
        features.to_csv(out / "backfill_features.csv", index=False)
        logger.info("Dry run: wrote artifacts/backfill_raw.csv and backfill_features.csv")
        return

    fs = feature_store.get_feature_store()
    raw_fg = feature_store.raw_group(fs)
    # Keep live-only values (AQICN, OpenWeather current weather) saved by hourly runs, so a
    # re-run backfill never blanks them and their feature columns stay filled.
    raw = merge_raw(feature_store.read_since(raw_fg, start), raw)
    features = build(raw)
    log_summary(raw, features)

    feature_store.upsert(raw_fg, raw)
    group = feature_store.features_group(fs)
    feature_store.upsert(group, features)
    feature_store.ensure_training_view(fs, group)
    logger.info("Backfill done.")


if __name__ == "__main__":
    main()
