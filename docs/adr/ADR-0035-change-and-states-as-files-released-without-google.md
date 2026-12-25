# ADR-0035: Change and US States as files, released from the owner's computer without Google Cloud

**Status:** Accepted · **Date:** 2026-12-24 · **Phase:** 7

## Context

The Google Cloud billing account closed on 9 December 2026, and with it
the live data service (Cloud Run) and the private bucket every deploy
read from. The Atlas, Segments and What Matters kept working — they read
files the site carries (ADR-0009) — but Change, US States and Correlates
said the service was offline, and no release could go out: the deploy
workflow's first step is the bucket.

The owner asked whether the site can run on Cloudflare alone, for free.
Its free tier serves files (20,000 per site, 25 MB each) but cannot run
the service: a free Worker has 10 ms of processor time and 128 MB of
memory, and containers are paid. So whatever a page shows has to be a
file made beforehand. ADR-0013 left Change and US States out of the files
because the transition matrices would multiply them; since ADR-0033 a
change answer carries no transitions unless asked, and the page never
asks.

Every request the two pages can make, measured on the release: 85 change
answers and 686 state answers, 771 files and 21 MB, in under 30 seconds.

## Decision

**1. The two pages are files, written by the service's own code.**
`python -m flourish_api.static_views` (`make static-views`; `make data`
ends with it) calls the same query layer and the same functions as
`/v1/change`, `/v1/states` and `/v1/aggregate`, and adds to
`data/static/`:

- `v1/<outcome>/change/<Y1-Y2>.json` — every comparison of waves the
  question supports, by country;
- `v1/<outcome>/<wave>/us_state/<stat>_by-state.json`, and
  `<stat>_overall.json` for the whole United States on the same state
  weight — the default statistic, and the median where the page offers it.

They are listed in the tier's index as `change`, `states` and
`states_overall`. It lives in the API package, not the pipeline, for the
reason `country_correlations` does (ADR-0020): the pipeline does not
depend on the API, and a second implementation could drift.

**2. The web app reads them first, as it reads every other file**
(`src/api/staticFirst.ts`), and still falls back to the service. Change
and US States lose their "offline" mark and US States offers Median
whether or not a service is up. Correlates alone keeps the mark; the
offline line names the five pages that work.

**3. A site may be built with no live service.** `VITE_API_BASE_URL=none`
makes every request that has no file read as offline at once, without a
request — not even the health check.

**4. Releases run from the computer that has the data.** `make deploy
TAG=vX.Y.Z` (`scripts/release.py`) refuses unless `main` is clean and in
step with GitHub, `data/static/` is exactly the files its index lists
from one data build, and Cloudflare is signed in; it builds, publishes to
Pages, reads the published copy back, and only then tags. `make
deploy-check` does everything short of publishing. The results are not
committed: the repository is public and holds no data (CLAUDE.md), so
GitHub has nothing to publish from.

**5. The Deploy workflow no longer runs on a tag, and no longer publishes
the web app.** It is kept, by hand only, to put the API back on Cloud Run
if the owner ever wants it.

## Alternatives considered

- **Reopen Google billing** — keeps every page as it was, but the trial
  is over and the owner chose a host with no bill to watch.
- **Cloudflare Containers or a paid Worker** — runs the service nearly
  unchanged, from $5 a month; "free tiers only" is a standing rule.
- **The database in the browser** (DuckDB-WASM) — would send every
  respondent's answers to every visitor; the data-use terms forbid it.
- **Commit the files, or keep them in a GitHub release, so CI can
  publish** — puts data in a public repository.
- **Cloudflare R2 as the private bucket** — would let CI publish again;
  one more account feature and secret for a release cut a few times a
  year from the one computer that builds the data anyway.

## Consequences

Easier: two more pages load from the edge, with no cold start and no
service to be down; a release needs one sign-in and no cloud build.

Harder: a release needs the computer that holds the data — CI still tests
every change, but does not publish. A change to the estimates now has to
be followed by `make static-views`, or the site shows the old figures;
the release check catches files of another data build, not of older code.

What still needs the service, and waits for the next steps the owner
agreed: Correlates' three views, the Atlas's Median and Segments' second
split. On US States' Median the fold comparing the two US figures is
absent, as the national one is a median by country.

A fault found on the way: a question never asked in the United States,
with answer codes outside the usual grid (`REL9`), made `/v1/states`
raise instead of answering with no rows. `proportion_records` now returns
no rows, as a mean of nobody does.

Revises ADR-0007 (the deploy path), ADR-0009 (what the tier holds) and
ADR-0013 (Change and US States API-only).
