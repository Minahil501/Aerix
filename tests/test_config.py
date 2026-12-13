from src.config import CONFIG, METRICS, Secrets


def test_city_is_lahore():
    assert CONFIG.city.name == "Lahore"
    assert (CONFIG.city.lat, CONFIG.city.lon) == (31.5204, 74.3587)


def test_six_metrics():
    assert METRICS == ("aqi", "temperature", "precipitation", "humidity", "uv", "wind")


def test_alert_tiers_are_ordered():
    a = CONFIG.alerts
    assert a.aqi.sensitive < a.aqi.everyone < a.aqi.hazardous
    assert a.uv.sensitive < a.uv.everyone < a.uv.extreme
    assert a.temperature.cold < a.temperature.sensitive_heat < a.temperature.heat


def test_drift_defaults():
    d = CONFIG.drift
    assert d.psi_threshold == 0.2
    assert d.mae_ratio_threshold == 1.5
    assert d.min_samples == 48
    assert d.retrain_cooldown_h == 24


def test_secrets_read_from_env(monkeypatch):
    monkeypatch.setenv("AQICN_TOKEN", "dummy")
    secrets = Secrets(_env_file=None)
    assert secrets.aqicn_token is not None
    assert secrets.aqicn_token.get_secret_value() == "dummy"
    assert "dummy" not in repr(secrets)


def test_empty_secret_counts_as_unset(monkeypatch):
    monkeypatch.setenv("AQICN_TOKEN", "")
    assert Secrets(_env_file=None).aqicn_token is None


def test_secret_values_are_stripped(monkeypatch):
    monkeypatch.setenv("OPENWEATHER_API_KEY", " \nvalid-key\r\n")
    monkeypatch.setenv("HOPSWORKS_PROJECT", " agentweather \n")

    secrets = Secrets(_env_file=None)

    assert secrets.openweather_api_key.get_secret_value() == "valid-key"
    assert secrets.hopsworks_project == "agentweather"
