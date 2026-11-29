# AgentWeather (Aerix)

24-hour forecasts of six metrics for **Lahore, Pakistan**: AQI, temperature, precipitation, humidity, UV index and wind. A **LangGraph agent layer** writes hazard alerts and a news-style report and monitors data and model drift. It runs on a free-tier, serverless stack: GitHub Actions, Hopsworks, Groq, Hugging Face Spaces and Vercel.

> 10Pearls SHINE Internship, Cohort 10. Work in progress; see [PROGRESS.md](PROGRESS.md).

## Quick start

Requirements: [uv](https://docs.astral.sh/uv/) and Docker Desktop.

```bash
uv sync --all-extras            # installs Python 3.11 + all deps
cp .env.example .env            # then fill in your keys
uv run python scripts/check_keys.py
uv run ruff check . && uv run pytest
uv run pre-commit install
```

Containers:

```bash
docker compose --profile jobs build
docker compose --profile jobs run --rm pipelines src.ingestion.run
```

## Layout

| Path | Contents |
|---|---|
| `src/` | config, ingestion, training, agents, log writers |
| `api/` | FastAPI app (Phase 6) |
| `web/` | Next.js dashboard (Phase 7) |
| `docker/` | pipelines image |
| `notebooks/` | EDA only |
| `docs/decisions.md` | decision log |
