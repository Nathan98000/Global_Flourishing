# infra/

- **`Dockerfile`** — the API image (FastAPI + uvicorn; from Phase 3 the DuckDB
  file is baked in alongside). Build from the repo root:
  `make docker-build`, run locally with `make docker-run`.
- **Railway** runs the API (`railway.json`, ADR-0036): the free plan, 512 MB
  and one processor, asleep when idle; `make service` uploads it
  (`scripts/service.py`).
- **Cloud Run** ran the API until December 2026 (ADR-0035), and can again: `--allow-unauthenticated --port=8080
  --memory=512Mi --cpu=1 --min-instances=0 --max-instances=2` (free tier,
  scale-to-zero).
  The liveness probe is `/health`. Never expose `/healthz` as a public path
  on Cloud Run: its front end intercepts that exact path on `*.run.app` and
  returns its own 404 before the request reaches the container.
- **Cloudflare Pages** serves `apps/web/dist` (direct upload via wrangler;
  build command `pnpm install --frozen-lockfile && pnpm -C apps/web build`,
  output `apps/web/dist`).
  The release passes `--branch=main` to `wrangler pages deploy`, so
  Cloudflare files the upload as the production deployment, never a preview.

The site is published by `make deploy TAG=vX.Y.Z` (`scripts/release.py`);
the API by `make service`, or on Cloud Run by running
`.github/workflows/deploy.yml` by hand, which skips cleanly until the secrets and variables exist.
**The one-time cloud setup — GCP Workload Identity Federation,
Cloudflare project and token, GitHub secrets/variables — lives in
[docs/SETUP.md](../docs/SETUP.md).**
