# syntax=docker/dockerfile:1.7
# ResolveGraph API: FastAPI on Python 3.12, PostgreSQL 16 + pgvector ready (psycopg binary).
# Build context: repository root (docker compose service "api"), so profiles,
# scripts, and evals ship next to the backend exactly as in a local checkout.

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    APP_ENV=production \
    APP_LLM_MODE=mock \
    HOST=0.0.0.0 \
    PORT=8000 \
    DATABASE_URL=sqlite:////data/resolvegraph_demo.db

WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install -r backend/requirements.txt

COPY backend/app backend/app
COPY backend/pyproject.toml backend/pyproject.toml
COPY profiles profiles
COPY scripts scripts
COPY evals evals
COPY run.py run.py

RUN useradd --create-home --uid 10001 resolvegraph \
    && mkdir -p /data \
    && chown -R resolvegraph:resolvegraph /app /data
USER resolvegraph

EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/health', timeout=2).read()" || exit 1

CMD ["python", "run.py"]
