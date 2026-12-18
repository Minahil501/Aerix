"""Download `weather_features` from Hopsworks to a local Parquet file for EDA and training.

Usage:
    uv run python scripts/export_features.py [--out artifacts/features.parquet]

Reading works on Windows too (only Hopsworks *writes* need Linux). If it fails locally, run:
    docker compose --profile jobs run --rm pipelines scripts.export_features
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

# Allow `python scripts/export_features.py` from the repo root as well as `-m scripts...`.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.ingestion.feature_store import features_group, get_feature_store  # noqa: E402
from src.logging.setup import configure_logging  # noqa: E402
from src.training.data import FEATURES_PATH, prepare  # noqa: E402

logger = logging.getLogger(__name__)


def main(argv: list[str] | None = None) -> int:
    """Read the whole feature group, tidy it and write it as Parquet."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=FEATURES_PATH, help="output Parquet path")
    args = parser.parse_args(argv)

    configure_logging("export-features")
    frame = prepare(features_group(get_feature_store()).read())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    frame.to_parquet(args.out, index=False)
    logger.info(
        "Wrote %s rows x %s columns (%s -> %s) to %s",
        len(frame),
        frame.shape[1],
        frame["timestamp"].min(),
        frame["timestamp"].max(),
        args.out,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
