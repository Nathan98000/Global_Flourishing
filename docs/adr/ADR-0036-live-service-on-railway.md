# ADR-0036: The live data service on Railway's free plan, uploaded from the owner's computer

**Status:** Accepted · **Date:** 2026-12-24 · **Phase:** 7

## Context

Since ADR-0035 every page but Correlates reads files the site carries.
What is left needs the service, which has had no host since the Google
Cloud billing account closed: Correlates' three views, the Atlas's Median
and Segments' second split. The plan was to turn those into files too, in
two steps, Compare two — any question against any other — the hardest.

The owner asked for a free host instead. Read on each host's own pages on
24 December 2026: Railway's free plan gives a service up to one processor
and 512 MB (the shape it had on Cloud Run), $5 of use a month with no
payment card, stops when that is spent, takes an upload straight from a
computer, and puts an idle service to sleep. Render's free plan gives a
tenth of a processor and about a minute's wake; measured in a container
held to that size, a country's Find related took 11 s. The others want a
card, bill past an allowance, or cannot run it.

Measured at Railway's size (one processor, 512 MB, no swap), with the
real data: it starts in half a second and answers one visitor in 0.1–1.1
s. But ten different heavy requests at once **ran out of memory and killed
it** — on Cloud Run too, had ten people ever asked at once.

## Decision

**1. The service runs on Railway; the site stays on Cloudflare Pages.**
The pages that read files do not depend on it.

**2. It is uploaded from the computer that has the data.** `make service`
(`scripts/service.py`) refuses unless `main` is clean and on GitHub and
the database and `data/static/` are of one build; copies exactly what the
image is built from — the code, the lock file, the database, its manifest
and the countries' correlations — into an empty folder; refuses anything
else in it; uploads that folder; and reads `/health` back for this commit
and this data. Railway's settings (the health check, asleep when idle) are
set by the same command: its settings file, `railway.json`, is not read
for new services. The database holds each respondent's answers: it goes to
the private service only, never to GitHub, and the API answers with
aggregates only, as before. `make service-check` uploads nothing.

**3. The image keeps correlations already made from its data**
(`country_correlations --if-needed`). Computing them takes about three
minutes of a builder whose limits are not published; the file made here
equals the image's own exactly (699,554 rows). Another data build's file,
or another estimator's, is computed again.

**4. Requests that need work take turns** (`FA_REQUESTS_AT_ONCE`, 1).
Requests answered from memory or by a 304 do not wait. The same ten at once
are answered in about 2 s each. The image also caps the libraries' threads
and DuckDB's memory (128 MB; as fast as 256): 330 heavy requests, eight
at a time, peaked at 485 MB with none refused.

**5. The rate limit reads the visitor's address where Railway puts it**
(`X-Real-IP`), before `X-Forwarded-For`: otherwise all visitors would
share one allowance.

**6. The site waits for a sleeping service.** A request that does not get
through is tried again — after 1, 2, 3 … up to 5 s — for 30 s in a release
(`VITE_API_WAKE_MS`; 3 s elsewhere) before it reads as offline, and an
outage is waited out once a visit. An answer of the service's own, an
error included, is never asked for twice. Until the wait is over the nav
says nothing: "offline" is no longer shown while the first answer is
still on its way. The health check every page makes wakes the service, so
it is usually up before anyone opens Correlates.

**7. A release finds the service by itself.** `make service` notes its
address in `.env.release` (git-ignored); `make deploy` builds the site for
it, once it answers with the same data as the files. `API_BASE_URL=none
make deploy …` publishes without it.

## Alternatives considered

- **Finish the move to files** (ADR-0035's next steps) — never sleeps and
  costs nothing, but Compare two by country, wave and method is a very
  large set of files. Still open, one page at a time, if waking bothers
  visitors.
- **Render** — see above; and its private images go through a registry,
  so the data would sit in a third place.
- **A private image in GitHub's registry** — Railway takes private images
  on its Pro plan only.
- **Two requests at a time** — no faster on one processor, nearer the
  memory limit.

## Consequences

Easier: everything the site offers works again, at no cost; a release and
a service update are each one command from one computer.

Harder: the first visitor after a quiet spell waits for the service to
wake. If the month's $5 is spent, those views read as offline until the
next month; the rest of the site is unaffected. A new data build now has
to go to both: `make deploy` refuses while the service has another.

A fault found by the load test: Compare two failed when a long scale met
a question under 50 people had answered (Germany's 19 answers on Jewish
teachings) — one internal step still hid groups that small. Fixed; 1,360
of the thinnest comparisons answer.

Revises ADR-0007 (where the image is built and runs), ADR-0033 (one health
retry) and ADR-0035 (a site with no live service).
