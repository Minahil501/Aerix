# AgentWeather API (FastAPI). Build context: the repository root.
#   docker build -f api/Dockerfile -t agentweather-api .
# Works on Render (which sets PORT) and Hugging Face Spaces (PORT 7860, UID 1000).
FROM python:3.11-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.10 /uv /usr/local/bin/uv
# Hugging Face Spaces runs containers as UID 1000; Render accepts any user.
RUN useradd -m -u 1000 user
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
# Core + api extra only: no torch, LightGBM or LangGraph in this image.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra api --no-install-project
COPY src ./src
COPY api ./api
# Files the API serves directly: training results, SHAP explanations, EDA charts.
COPY artifacts/model_comparison.json artifacts/baseline_metrics.json ./artifacts/
COPY artifacts/shap/*.json ./artifacts/shap/
COPY artifacts/eda/*.json ./artifacts/eda/
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra api && chown -R user /app
ENV PATH="/app/.venv/bin:$PATH" PORT=7860
USER user
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
    CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://localhost:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
