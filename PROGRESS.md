# Progress

| Phase | Title | Status | Date |
|---|---|---|---|
| 0 | Accounts, repo setup, scaffolding, containers | 🟡 In progress | 2026-11-29 |
| 1 | Ingestion, backfill, Feature Store, hourly automation | ⬜ Not started | |
| 2 | EDA and baseline | ⬜ Not started | |
| 3 | Training pipeline, Model Registry, explainability | ⬜ Not started | |
| 4 | Logs, LangGraph agents, LLM fallbacks | ⬜ Not started | |
| 5 | Drift Agent | ⬜ Not started | |
| 6 | FastAPI | ⬜ Not started | |
| 7 | Next.js frontend | ⬜ Not started | |
| 8 | Report, README, polish | ⬜ Not started | |

## Phase 0 checklist

- [x] Repo layout, `pyproject.toml` (uv), ruff, pre-commit, `.gitignore`, `.dockerignore`, `.env.example`
- [x] `src/config.py` (Lahore, thresholds, feature/model/drift params)
- [x] `scripts/check_keys.py`
- [x] `docker/pipelines.Dockerfile`, `docker-compose.yml` (pipelines only)
- [x] `ci.yml` (ruff + pytest + docker build)
- [x] Accounts: GitHub ✅ · OpenWeather ✅ · AQICN ✅ · Hopsworks ✅ (project `aerix`) · Groq ✅ · Docker Desktop ✅
- [x] `.env` filled locally
- [ ] GitHub Secrets added (owner to confirm)
- [ ] Slimmer pipelines image rebuilt and verified
- [x] `check_keys.py` all ✅ (2026-11-30)
- [ ] CI green on the Phase 0 PR

## Final requirements (section 2)

- [ ] End-to-end automated forecasting system with a working agentic layer
- [ ] Dashboard: 24h forecasts for all six metrics
- [ ] Dashboard: news-style report
- [ ] Dashboard: Agent Activity panel (alerts)
- [ ] Dashboard: EDA + SHAP/LIME
- [ ] Dashboard: drift events and metrics
- [ ] Dashboard: failed agent calls
- [ ] `REPORT.md`
