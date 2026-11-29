from scripts import check_keys
from src.config import Secrets


def test_missing_keys_fail_without_crashing(monkeypatch):
    # Open-Meteo needs no key, so drop it to keep the test offline.
    keyed = tuple(c for c in check_keys.CHECKS if c is not check_keys.check_open_meteo)
    monkeypatch.setattr(check_keys, "CHECKS", keyed)
    for name in ("OPENWEATHER_API_KEY", "AQICN_TOKEN", "HOPSWORKS_API_KEY", "GROQ_API_KEY"):
        monkeypatch.delenv(name, raising=False)

    results = check_keys.run_checks(Secrets(_env_file=None))

    assert len(results) == len(keyed)
    assert not any(r.ok for r in results)
    assert all("is not set" in r.detail for r in results)
