import json
import logging
from datetime import UTC, datetime

from src.logging.setup import JsonFormatter, configure_logging, hourly_run_id


def test_hourly_run_id():
    assert hourly_run_id(datetime(2026, 12, 13, 4, 37, tzinfo=UTC)) == "20261213T0400Z"


def test_json_lines_carry_run_id(capsys):
    configure_logging("20261213T0400Z")
    logging.getLogger("x").info("hello %s", "world")
    line = capsys.readouterr().err.strip().splitlines()[-1]
    entry = json.loads(line)
    assert entry["run_id"] == "20261213T0400Z" and entry["msg"] == "hello world"
    assert isinstance(JsonFormatter(), logging.Formatter)
