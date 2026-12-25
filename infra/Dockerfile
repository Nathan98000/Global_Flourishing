# Flourish Atlas API image, for Railway (ADR-0036) or Cloud Run.
# Build from the repo root: docker build -f infra/Dockerfile -t flourish-api .

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS build

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy

COPY pyproject.toml uv.lock ./
COPY services/api/pyproject.toml services/api/pyproject.toml
COPY pipeline/pyproject.toml pipeline/pyproject.toml
COPY stats/pyproject.toml stats/pyproject.toml
RUN uv sync --frozen --no-install-workspace --no-dev --package flourish-api

COPY services/api services/api
COPY stats stats
# --no-editable: only .venv is copied to the runtime stage, so workspace
# packages must be installed into site-packages, not linked back to /app.
RUN uv sync --frozen --no-dev --no-editable --package flourish-api

FROM python:3.12-slim-bookworm

WORKDIR /app
COPY --from=build /app/.venv /app/.venv
ENV PATH="/app/.venv/bin:$PATH"

# The data layer rides in via the staging directory: `make service`
# (scripts/service.py) puts flourish.duckdb + manifest.json there from the
# computer that built them, the Cloud Run workflow from its private bucket
# (docs/SETUP.md). CI builds with the
# directory empty — the app boots, /health reports data=absent, and /v1
# endpoints 503 honestly (ADR-0007).
COPY infra/data-stage/ /app/data/
ENV FA_DATA_PATH=/app/data/flourish.duckdb

# Every country's correlations (ADR-0020) — what "All countries" averages
# and the country-by-country views show — computed once here from the
# staged data by the same frames and estimator the API runs on demand, and
# read at startup: a sweep over every country is too slow for the 1 CPU
# instance to take per request. A file staged with the data and made from
# it is kept: the computation takes minutes a host's builder may not allow.
# With no data staged (CI) it writes nothing and the API boots as before.
RUN python -m flourish_api.country_correlations --if-needed

# The service is sized for one processor and 512 MB; a host that shows it
# every core of a large machine must not have it start a thread (and its
# memory) on each.
ENV POLARS_MAX_THREADS=2 OPENBLAS_NUM_THREADS=1 MALLOC_ARENA_MAX=2
# DuckDB at 128 MB answers as fast as at 256 and leaves room (ADR-0036).
ENV FA_DUCKDB_MEMORY_LIMIT=128MB

# Set by the deploy workflow so /health reports the build.
ARG GIT_SHA=""
ENV FA_GIT_SHA=$GIT_SHA

RUN useradd --create-home --uid 1000 app
USER app

# The host injects PORT; default to 8080 for local runs.
ENV PORT=8080
EXPOSE 8080
CMD ["sh", "-c", "uvicorn flourish_api.main:app --host 0.0.0.0 --port ${PORT}"]
