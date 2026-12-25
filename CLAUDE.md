# CLAUDE.md — Flourish Atlas

Interactive explorer for the Global Flourishing Study (GFS): survey-weighted
estimates with design-based CIs across 23 countries, Waves 1–2 (2023–2024)
plus a midyear survey. Read `docs/PROPOSAL.md` before non-trivial work — it is
the source of truth for scope, data semantics (weights, sentinel codes,
midyear administration modes), and the phase plan.

## Repo map

| Path | Contents |
|---|---|
| `apps/web/` | React 18 + TS + Vite. Views (`src/views/`: Atlas and US States (2024 only — ADR-0037, ADR-0040; US States is one chart under the US average, no map — ADR-0041), Segments (`BreakdownsView`), Codebook (reached from Methods, not the nav — ADR-0021), Methods (renders `docs/METHODS.md` with the diagrams of `src/views/methods/`)) over a static-first fetch layer (`src/api/` — ADR-0009), Observable Plot charts (`src/charts/`, colors are `var(--token)` strings only), design tokens (`src/styles/tokens.css`, one light theme — ADR-0023 — contrast-tested), typed URL state (`src/state/`, API param names, defaults omitted). Tests: vitest (`src/__tests__/`, needs `make web-fixtures`), Playwright journeys (`e2e/`), Lighthouse (`lighthouserc.cjs`) + bundle budget (`scripts/check-budget.mjs`). `src/config.ts` is the only reader of `import.meta.env`. |
| `services/api/` | FastAPI (`flourish_api`), `create_app()` factory, `FA_*` settings in `config.py`. `/v1` endpoints over a read-only DuckDB (`data.py`; absent data → honest 503s), catalog-validated queries (`queries.py`), frame assembly with filters-as-domains (`frames.py`), ETag/LRU/rate-limit middleware (`ops.py`), every country's correlations precomputed when the image is built (`country_correlations.py`, ADR-0020), Change and US States written as files into the static tier by the routes' own functions (`static_views.py`, ADR-0035). Tests run against a synthetic DuckDB (`tests/synthetic_db.py`); `built` marker for real-data tests. |
| `stats/` | `flourish_stats` — survey-weighted estimators with design-based CIs (Taylor over strata/PSU, Kish fallback), the wave→weight→eligibility table (with the midyear pairings), the plain average over countries behind "All countries" and the coverage its ranked lists need — a question asked in at least half the countries (`averaging.py`, ADR-0020), suppression machinery (serving default: `NO_SUPPRESSION`, ADR-0011 — every cell shown; `FA_SUPPRESSION_*` restores the 50/100 rule), the correlates ranking floor (`CORRELATES_MIN_N`, ADR-0015), the derived-score bin rule (`outcomes.score_bins`) and the US state names (`states.py`). `stats/verify/` holds the R `survey` parity harness. |
| `pipeline/` | `flourish_pipeline` — codebook parser (`codebook/`), curated overrides (`overrides/*.yaml`), and the run pipeline: ingest → reshape → derive → validate → manifest. `notebooks/01_data_quirks.ipynb` documents the release's surprises. |
| `data/` | Pipeline outputs; git-ignored except `README.md` and `manifest.json`. |
| `docs/` | `PROPOSAL.md`, `SETUP.md` (hand-off checklist), `adr/`. |
| `infra/` | `Dockerfile` (API image, repo root as build context). |
| `scripts/` | `github-setup.sh` (idempotent milestones/labels/issues/project), `web_fixtures.py` (the synthetic tier), `release.py` (`make deploy`: check, build, publish to Cloudflare Pages, tag — ADR-0035), `service.py` (`make service`: the live service onto Railway — ADR-0036). |

## Commands

`make help` lists everything. The ones that matter: `make setup`, `make lint`,
`make typecheck`, `make test`, `make api` (:8080), `make web`,
`make web-fixtures` (synthetic static tier into `apps/web/public/data` —
vitest/Playwright/Lighthouse run against it; CI never sees real data),
`make build`, `make data` (needs `data/raw/`; ends with `make static-views`,
which writes Change and US States as files — rerun it after any change to
their estimates), `make country-correlations`
(every country's correlations beside the built data; `make service` sends
the file, and an image without a current one computes its own), `make parity` (R `survey` parity; needs the built data +
`Rscript`), `make deploy-check` (rehearse a release; publishes nothing),
`make deploy TAG=vX.Y.Z` (main only, clean tree, from the computer with
`data/`: publishes to Cloudflare Pages, then tags — ADR-0035), `make
service` (same conditions: the live service onto Railway, before the
release when the data or the API changed — ADR-0036;
`.github/workflows/deploy.yml`, by hand only, is the Cloud Run way).

## Conventions

- **Conventional commits** (`feat(api): …`, `ci: …`, `docs(adr): …`).
- **Every significant decision gets an ADR** in `docs/adr/` (MADR format,
  see `docs/adr/template.md`).
- **Tests accompany code.** Python: pytest under each package's `tests/`;
  web: vitest next to `src/`. Pyright runs strict on `src/`.
- **Never commit data.** No CSV/Parquet/DuckDB/PDF, no sample rows, ever
  (data-use terms). Guards: `.gitignore`, pre-commit `forbid-data-files` +
  large-file hooks. Raw files live outside git; see `data/README.md`.
- **Sentinels are per-variable.** Never apply a global "98/99 → null"
  rule: `AGE` uses −998/998/999 (98 and 99 are real ages), country-specific
  variables use −9998/9998/9999, and some parenthesised codebook labels are
  answers (`INCOME` 9900, `SELFID2` 9997, childhood 97). The catalog's
  per-variable `nonresponse_codes` is the only source of truth.
- **Tests needing raw data carry the `raw` pytest marker** and are
  auto-skipped when `data/raw/` is absent (pipeline/tests/conftest.py), so
  CI never needs the data files. **Tests needing the built data carry the
  `built` marker** (stats/conftest.py), auto-skipped when
  `data/parquet/respondents.parquet` is absent — the R-parity test in
  `stats/verify/` included.
- **Weight and eligibility facts live only in `flourish_stats.weights`**
  (the wave→weight→eligibility table): which weight goes with which wave
  combination, the `w_r2` populated-for-everyone quirk, the
  `midyear_type = 1` restriction on MY→Y2 comparisons, and which state
  column each state-scope weight is calibrated to (`state` for the Wave 1
  weight, `state_y2` for every later one — `spec.state_column`), which
  spec a midyear answer paired with another wave's takes (`pairing_spec`:
  `y1_my` for 2023, `y1_my_y2` for 2024 — never `my_y2`). A US
  respondent's `state`/`state_y2` is the state they live in (`REGION1`),
  never the release's pooled small-state group (ADR-0028). No weight
  pools the countries: "All countries" is the plain average of the
  countries' own estimates (`flourish_stats.averaging`, ADR-0020). Engine,
  API and docs read from it; never restate those rules elsewhere.
- **Signed statistics follow the label (ADR-0015).** Every catalog item
  carries `polarity` (set in `overrides/variables.yaml` from its endpoint
  labels); change, correlations and adjusted coefficients are computed on
  values aligned so higher = more of what `display_name` names
  (`flourish_stats.io.aligned_expr`, applied in `flourish_api.frames`).
  Means and shares are never re-coded. A categorical item's change is
  the change in share per level (`change_share`), never a mean of codes. Likewise the
  servable-outcome allow-list and derived-score registry live only in
  `flourish_stats.outcomes` (API + static exporter both read it).
- **The API and the static exporter share one response envelope**
  (ADR-0008): `flourish_api.schemas.EstimateResponse` is the contract,
  and `services/api/tests/test_static_contract.py` validates the
  exporter's files against it in CI. Change the envelope in both places
  or that test fails.
- **API frames: filters are domains.** Only country filters may subset
  rows (strata nest within countries); every other filter must null the
  outcome outside the domain (`flourish_api.frames`) or SEs silently
  diverge from R's domain semantics.
- **The front end computes no statistics and owns no labels.** Every
  label, wording, value label, direction, polarity, country name, US
  state name (`meta.state_labels`), breakdown short label, derived-score
  bin label, suppression threshold and CI level comes from the server
  (`/v1/meta`, `/v1/variables`, or their static-tier mirrors);
  `default_stat` rides on every variable summary. Two deliberate client-side exceptions:
  the static path computation (mirrors the exporter's naming; a miss
  falls back to the API — ADR-0009), and the picker's topic and
  subtopic *names* (`apps/web/src/topics.ts` — display names for the
  catalog's family and `subfamily` codes, owner decisions, design review
  Sept 2026 and ADR-0016; which measures sit under each topic and
  subtopic is still the server's, bar one web-side move: the PHQ-2 and
  GAD-2 scores and flags are listed under Mental health, ADR-0018).
  The Correlates picker's "built from the same answers" reason
  intersects the scores' components from their catalog details; the
  API's 422 stays the judge (ADR-0019).
  Chart colors are `var(--token)` strings from `tokens.css`, never hex
  in chart code (ADR-0010; scale windows fit the data — see its
  "Revised" section — except a correlation's, fixed at −1 to 1, and
  Compare two's shares, in fixed bins; ADR-0018, ADR-0019).
- **The generated client is committed and drift-checked**: after any
  API schema change run `uv run python -m flourish_api.openapi >
  apps/web/openapi.json && pnpm -C apps/web gen:api` and commit both.
- **Never invent cloud identifiers.** Project IDs, regions, URLs come from
  GitHub secrets/variables named in `docs/SETUP.md`; deploy jobs skip
  cleanly when they are absent.
- **Free tiers only.** Railway: 512 MB, 1 CPU, $5 of use a month, asleep
  when idle (ADR-0036); Cloud Run, if used again: 512 MiB, 1 CPU, min 0,
  max 2 instances. Uncached `/v1` requests are computed one at a time
  (`FA_REQUESTS_AT_ONCE`): ten heavy ones together exceed 512 MB.
- **Health endpoint is `/health`, never `/healthz`.** Cloud Run's front end
  intercepts the exact path `/healthz` on `*.run.app` and returns its own 404
  before the container sees the request.
- Numbers shown to users always carry weight and CI; the page shows no
  data table and no line under a chart (ADR-0022, ADR-0024): every hover
  card is `charts/theme.ts tipText`'s — what the mark is, the value as
  what it is (mean, median, share), `95% CI: [X, Y]` (the level from the
  row), and the unweighted n in words that say what it counts (a share's
  n is the people who gave that answer) — on US States the short form,
  `N = X` and no scale (ADR-0041); an estimate few people are
  behind is shown with an asterisk, never withheld (ADR-0019);
  associations, not causes (proposal §4.4).

## Phases (docs/PROPOSAL.md §7)

0 Foundations ✅ · 1 Data pipeline ✅ · 2 Statistics engine ✅ · 3 API ✅ ·
4 Front-end MVP ✅ · 5 Panel/midyear/US views · 6 Correlates ·
7 Hardening · 8 Launch. Scope work to the current phase; later-phase
work gets a loud "Not implemented: Phase N" stub, not a partial
implementation (in the web app: omitted from the nav, not dead links).

## Hand-off

Anything only the repo owner can do (cloud accounts, secrets, GitHub scopes)
goes into `docs/SETUP.md` as exact copy-pasteable commands — don't block on it.
