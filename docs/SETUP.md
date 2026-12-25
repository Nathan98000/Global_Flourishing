# SETUP.md — hand-off checklist

Everything only the repo owner can do. **To release the site you need only
§9**, and for the live data service behind Correlates, the Atlas's Median
and Segments' second split **§10**: since December 2026 both go out from
this computer, to Cloudflare (ADR-0035) and Railway (ADR-0036). Sections
0, 1, 3, 4, 7 and 8 set up the service on Google Cloud instead; nothing
uses them today, and they are kept for anyone who wants that host again.

Each step is copy-pasteable; replace the `export` values in step 0 with
your own.

## 0. Pick identifiers

```sh
export PROJECT_ID="flourish-atlas"        # your GCP project id (globally unique)
export REGION="us-east1"                  # suggested default
export REPO="Nathan98000/Global_Flourishing"
export SA_NAME="flourish-deploy"
```

**Already set up?** Steps 1–4 have been done for this repo, so a fresh shell
should *recover* the real identifiers rather than re-type the defaults above —
the project id you actually got may differ (project ids are globally unique),
and `$SA_EMAIL` built from the wrong one fails later with "Service account …
does not exist".

```sh
gh variable list                      # GCP_PROJECT_ID, GCP_REGION, CLOUD_RUN_SERVICE, …
export PROJECT_ID="<the GCP_PROJECT_ID value>"
export REGION="<the GCP_REGION value>"
gcloud config set project "$PROJECT_ID"

gcloud iam service-accounts list      # copy the deploy account's email
export SA_EMAIL="<that email>"
```

## 1. Google Cloud (API on Cloud Run)

Requires the [gcloud CLI](https://cloud.google.com/sdk/docs/install), logged
in (`gcloud auth login`) with billing enabled on the project (free tier is
enough; billing must merely be attached).

```sh
gcloud projects create "$PROJECT_ID"   # skip if it exists
gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com iamcredentials.googleapis.com

# Artifact Registry repo the workflow pushes to (name "flourish" is hard-coded in deploy.yml)
gcloud artifacts repositories create flourish \
  --repository-format=docker --location="$REGION"

# Deploy service account
gcloud iam service-accounts create "$SA_NAME" --display-name="Flourish Atlas deploys"
export SA_EMAIL="$SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"
for role in roles/run.admin roles/artifactregistry.writer roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$SA_EMAIL" --role="$role"
done

# Workload Identity Federation (no JSON keys): pool + GitHub OIDC provider,
# restricted to this repository
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
gcloud iam workload-identity-pools create github \
  --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc github-oidc \
  --location=global --workload-identity-pool=github \
  --display-name="GitHub OIDC" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository == '$REPO'"

# Let workflows from this repo impersonate the deploy service account
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

# The value for the GCP_WORKLOAD_IDENTITY_PROVIDER secret:
echo "projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github-oidc"
```

## 2. Cloudflare (web on Pages)

1. Create the Pages project (direct upload):
   `npx wrangler@latest pages project create flourish-atlas --production-branch=main`
   (or dashboard → Workers & Pages → Create → Pages → Direct upload).
2. To publish from this computer, sign in once: `npx wrangler@4 login`. The
   steps below are only for publishing from somewhere with no browser —
   set the token as `CLOUDFLARE_API_TOKEN`.
3. Create an API token: dashboard → My Profile → API Tokens → Create Token →
   "Edit Cloudflare Workers"-style custom token with **Account · Cloudflare
   Pages · Edit** permission only.
4. Account ID: dashboard → Workers & Pages → right sidebar, or
   `npx wrangler@latest whoami`.

If you deploy from the dashboard's git integration instead of this repo's
workflow, the build settings are: build command
`pnpm install --frozen-lockfile && pnpm -C apps/web build`, output directory
`apps/web/dist` — but a site built that way has no data files; `make
deploy` (§9) is the intended path.

## 3. GitHub secrets and variables

```sh
gh secret set GCP_WORKLOAD_IDENTITY_PROVIDER --body "projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/providers/github-oidc"
gh secret set GCP_SERVICE_ACCOUNT --body "$SA_EMAIL"

gh variable set GCP_PROJECT_ID --body "$PROJECT_ID"
gh variable set GCP_REGION --body "$REGION"
gh variable set CLOUD_RUN_SERVICE --body "flourish-atlas-api"
```

Deploy jobs turn on automatically once these exist (the preflight job in
`.github/workflows/deploy.yml` checks for them); there is no separate
enable flag.

## 4. First real deploy

The API goes to Cloud Run when the Deploy workflow is run by hand, from
`main`:

```sh
gh workflow run deploy.yml && gh run watch
```

Copy the Cloud Run URL from the "API → Cloud Run" job, let the site's
address call it, and run the workflow again; then release the site with
that service named (§9):

```sh
gh variable set WEB_ORIGIN --body "https://<pages-url>"
API_BASE_URL="https://<cloud-run-url>" make deploy TAG=vX.Y.Z
```

## 5. Optional: branch protection

Ruleset on `main` requiring the four `ci` checks on PRs, with admins still
able to push directly: repo → Settings → Rules → Rulesets → New branch
ruleset → target `main`, enable "Require status checks to pass"
(`Python (lint · types · tests)`, `Web (lint · types · tests · build)`,
`API image builds`, `pre-commit (all files)`), and add a bypass for the
repository admin role.

## 6. GitHub milestones, labels, phase issues, project

The remote session has no `gh`, so run locally from the repo root:

```sh
bash scripts/github-setup.sh
```

Idempotent — safe to re-run. It creates the nine phase milestones (with due
dates), the labels, the eight phase issues, and sets the repo description
and topics. The final step creates the "Flourish Atlas" Projects v2 board;
if your `gh` token lacks the `project` scope it prints the fix
(`gh auth refresh -s project`) and exits successfully — re-run after
refreshing to create the board.

## Phase 1 — nothing required

The data pipeline needs no cloud resources: raw files live locally in
`data/raw/` and `make data` builds everything on a laptop.

## 7. Phase 3 — private data bucket (raw files in, built artefacts out)

The deploy workflow bakes `flourish.duckdb` into the API image; it never
enters git — it comes from a private GCS bucket. One-time setup (uses `$PROJECT_ID`/`$REGION`/`$SA_EMAIL`
from steps 0–1):

```sh
export BUCKET="$PROJECT_ID-flourish-data"   # any globally-unique name

# --public-access-prevention is a boolean flag in `gcloud storage` (it *means*
# "enforced"); passing `=enforced` fails with "ignored explicit argument".
gcloud storage buckets create "gs://$BUCKET" \
  --location="$REGION" --uniform-bucket-level-access \
  --public-access-prevention

# Confirm both settings took (publicAccessPrevention: enforced, uniform: true)
gcloud storage buckets describe "gs://$BUCKET" --format="yaml(public_access_prevention, uniform_bucket_level_access)"

# The deploy service account reads builds and writes them from CI
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$SA_EMAIL" --role="roles/storage.objectAdmin"

# Upload the three raw files (from wherever you keep them locally)
gcloud storage cp \
  data/raw/gfs_all_countries_wave2_with_midyear.csv \
  "data/raw/gfs_us-state-weight_wave2_with-midyear.csv" \
  data/raw/GFS_codebook_wave2.pdf \
  "gs://$BUCKET/raw/"

gh variable set GCS_DATA_BUCKET --body "$BUCKET"
```

Then run the data build once (and after any future raw-release change):

```sh
gh workflow run data-build.yml && gh run watch
```

It runs `make data` in CI (all stages including the static files), runs
the full test suite against the built data (R parity stays a local-only
gate — CI has no R), and uploads everything under
`gs://$BUCKET/builds/<data_version>/` with `builds/latest.txt` pointing at
it. The next run of the Deploy workflow bakes that build into the image;
until the bucket variable exists, it ships a data-less API that says so at
`/health`. Building the image also
precomputes every country's correlations from the staged data — what "All
countries" averages and the country-by-country views show (`python -m
flourish_api.country_correlations`, ADR-0020) — a few minutes of the
deploy job, nothing to set up; the API reads the file at start.

## 8. Optional: Sentry (API error reporting)

Create a (free-tier) Sentry project for Python/FastAPI, copy its DSN, then:

```sh
gh secret set SENTRY_DSN    # paste the DSN when prompted
```

and add `FA_SENTRY_DSN=${{ secrets.SENTRY_DSN }}` to the `env_vars` block
of the `deploy-api` job in `.github/workflows/deploy.yml` (left out by
default so the workflow stays secret-free for forks). The API initialises
Sentry only when `FA_SENTRY_DSN` is set.

## 9. Routine: releasing the site

From the computer that has `data/`, on a clean, up-to-date `main`:

1. **Data**, only when it has changed (a new raw release, or a change to
   the pipeline, the statistics or the API's answers):

   ```sh
   make data
   ```

   `make static-views` alone rewrites Change and US States.

2. **Rehearse.** Checks the files and builds the site; publishes nothing:

   ```sh
   make deploy-check
   ```

3. **Sign in to Cloudflare**, when the last sign-in has expired (Wrangler
   needs Node 22 or newer; where the shell's own is older, step 4 says the
   command to use):

   ```sh
   npx wrangler@4 login
   ```

4. **Release:**

   ```sh
   make deploy TAG=vX.Y.Z
   ```

   It refuses, with the reason, if anything is uncommitted, `main` differs
   from GitHub, `data/static/` holds anything but the exporters' files of
   one data build, or Cloudflare is not signed in. Otherwise it builds,
   publishes, reads the published files back, and pushes the tag.

If a release is wrong, Cloudflare keeps the earlier ones: dashboard →
Workers & Pages → flourish-atlas → Deployments → Rollback.

## 10. The live data service on Railway

Free, with no payment card: $5 of use a month, after which it stops until
the next month (it is never billed). It holds the built database — each
respondent's answers — so it is uploaded from this computer, never through
GitHub.

**Once.** Sign in (this also makes the account), then create the project
and its service, from the repository folder:

```sh
npx @railway/cli@5 login
```

```sh
npx @railway/cli@5 init --name flourish-atlas
```

```sh
npx @railway/cli@5 add --service api
```

**Each time the data or the API's code changes**, on a clean, up-to-date
`main` — before the release (§9), which refuses to publish files of one
data build for a service with another:

```sh
make service
```

It gathers only what the service needs, uploads it, waits for Railway to
build and start it, checks its answer, and notes its address in
`.env.release` (git-ignored), where `make deploy` finds it.
`make service-check` gathers and checks without uploading.

To publish the site without the service:

```sh
API_BASE_URL=none make deploy TAG=vX.Y.Z
```
