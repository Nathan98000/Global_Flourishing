# Flourish Atlas — top-level developer entry points (docs/PROPOSAL.md §5.1)
# Works with GNU make (Linux) and the make shipped with macOS dev tools.

.DEFAULT_GOAL := help

.PHONY: help setup data data-validate parity loadtest gen-client api static-views country-correlations web web-fixtures lint format typecheck test build docker-build docker-run service-check service deploy-check deploy clean

help: ## List available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

setup: ## Install Python + web dependencies and the pre-commit hook
	uv sync --all-packages
	pnpm install
	uv run pre-commit install

data: ## Build catalog/Parquet/DuckDB/report and the site's files from data/raw/ (see data/README.md)
	uv run flourish-pipeline run
	$(MAKE) static-views

data-validate: ## Re-run validation + manifest on existing outputs
	uv run flourish-pipeline run --from validate

parity: ## R survey parity: extract → reference.R → parity test (needs built data + Rscript)
	uv run python stats/verify/extract.py
	Rscript stats/verify/reference.R
	uv run pytest stats/verify/test_parity.py -q

loadtest: ## k6 hot-query profile against a running `make api` (brew install k6)
	k6 run infra/k6/hot-queries.js

gen-client: ## Regenerate the committed OpenAPI schema + TypeScript client
	uv run python -m flourish_api.openapi > apps/web/openapi.json
	pnpm -C apps/web gen:api

api: ## Run the API dev server on :8080
	uv run uvicorn flourish_api.main:app --reload --port 8080

web: ## Run the Vite dev server
	pnpm -C apps/web dev

static-views: ## Write Change and US States as files into data/static (ADR-0035; `make data` ends with it)
	uv run python -m flourish_api.static_views

country-correlations: ## Precompute every country's correlations beside data/flourish.duckdb (`make service` uploads the file)
	uv run python -m flourish_api.country_correlations

web-fixtures: ## Synthetic static tier into apps/web/public/data (vitest/Playwright/Lighthouse)
	uv run python scripts/web_fixtures.py

lint: ## ruff + eslint + prettier --check
	uv run ruff check .
	uv run ruff format --check .
	pnpm -C apps/web lint

format: ## ruff format + prettier --write
	uv run ruff format .
	pnpm -C apps/web format

typecheck: ## pyright + tsc
	uv run pyright
	pnpm -C apps/web typecheck

test: web-fixtures ## pytest (api, pipeline, stats) + vitest (against the fixture tier)
	uv run pytest
	pnpm -C apps/web test

build: ## Production web build + API Docker image
	pnpm -C apps/web build
	$(MAKE) docker-build

docker-build: ## Build the API image (repo root as context)
	docker build -f infra/Dockerfile -t flourish-api .

docker-run: ## Run the API image on :8080 and curl /health
	docker run -d --rm -p 8080:8080 --name flourish-api flourish-api
	@sleep 2 && curl -fsS localhost:8080/health && echo && docker stop flourish-api

service-check: ## Gather what the live service is built from and check it; uploads nothing
	uv run python scripts/service.py --check

service: ## Put the live data service on Railway from this computer (ADR-0036)
	uv run python scripts/service.py

deploy-check: ## Check data/static and build the site as a release would; publishes nothing
	uv run python scripts/release.py --check

deploy: ## Publish the site from this computer, then tag it: make deploy TAG=vX.Y.Z (ADR-0035)
	uv run python scripts/release.py $(TAG)

clean: ## Remove build artefacts and caches
	rm -rf apps/web/dist .pytest_cache .ruff_cache coverage.xml .coverage
	find . -name __pycache__ -type d -prune -exec rm -rf {} +
