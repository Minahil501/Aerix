"""Hourly ingestion entrypoint (``python -m src.ingestion.run``).

Placeholder until Phase 1; it exists so the pipelines image has a working default command.
"""

import logging

logger = logging.getLogger(__name__)


def main() -> None:
    """Run one ingestion cycle."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logger.info("Ingestion is not implemented yet (Phase 1).")


if __name__ == "__main__":
    main()
