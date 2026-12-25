"""Runtime settings, read from FA_-prefixed environment variables."""

from pathlib import Path
from typing import Literal

from flourish_stats import SERVING_POLICY
from flourish_stats.correlations import CORRELATES_MIN_N
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FA_")

    env: Literal["dev", "prod"] = "dev"
    port: int = 8080
    # Comma-separated allowed origins, e.g. "https://flourish-atlas.pages.dev"
    cors_origins: str = ""
    # Injected by the deploy workflow so /health can identify the build.
    git_sha: str | None = None

    # The baked DuckDB file (infra/Dockerfile stages it under /app/data in
    # the image; the default serves `make api` from a local `make data`
    # build). `data/manifest.json` is read from the same directory. A
    # missing file is a supported state: the app boots, /health says
    # data=absent, and /v1/* return 503 (see flourish_api.data).
    data_path: Path = Path("data/flourish.duckdb")

    # Every country's correlations, precomputed when the image is built
    # (flourish_api.country_correlations, ADR-0020); None means the default
    # file beside the DuckDB. Absent, every request is estimated on demand.
    country_correlations_path: Path | None = None

    # DuckDB tuning for the 512 MiB / 1 CPU Cloud Run shape. Values are
    # config, not code, so ADR-0007's measured tuning is an env change.
    duckdb_threads: int = 2
    duckdb_memory_limit: str = "256MB"

    # Small-cell serving policy (flourish_stats.SERVING_POLICY): a zero
    # threshold shows every cell (ADR-0011), and an estimate with fewer
    # than 30 people behind it is flagged — drawn hollow with an asterisk
    # (ADR-0031). Setting FA_SUPPRESSION_THRESHOLD=50 and
    # FA_SUPPRESSION_FLAG_BELOW=100 restores the pre-ADR-0011 rule; the
    # machinery in flourish_stats.suppression is untouched either way.
    suppression_threshold: int = SERVING_POLICY.threshold
    suppression_flag_below: int = SERVING_POLICY.flag_below

    # The ranked correlates sweep leaves out predictors with fewer complete
    # cases than this in the country (ADR-0015; the default lives with the
    # other correlates constants in flourish_stats.correlations). Named
    # predictors are always served — the matrix mutes such cells instead.
    correlates_min_n: int = CORRELATES_MIN_N

    # Compare two's cross-tab (ADR-0019): a cell is flagged — shown with an
    # asterisk, never withheld — when fewer than this many people gave
    # that pair of answers, or when its column holds fewer than the second.
    pair_cell_flag_below: int = 30
    pair_column_flag_below: int = 100

    # The adjusted associations (ADR-0014) are the API's most expensive
    # request and nothing on the site asks for them since ADR-0018, so
    # `/v1/correlates?adjusted=true` is a 422 unless FA_ADJUSTED_ENABLED
    # is set. The statistics code and its tests stay; setting the variable
    # (and restoring the model-card route) brings them back.
    adjusted_enabled: bool = False

    # In-process LRU over /v1 GET responses (entries, not bytes; responses
    # are small aggregates). 0 disables.
    cache_size: int = 256
    # How many uncached /v1 requests are computed at a time; the rest wait
    # their turn. More would be no faster on one processor, and ten heavy
    # ones together exceed 512 MB (measured, ADR-0036).
    requests_at_once: int = 1
    # Per-IP token bucket on /v1, enforced only in prod (Cloud Run sets
    # X-Forwarded-For, Railway X-Real-IP; per-instance limiting is acceptable at max 2
    # instances, ADR-0008). 0 disables.
    rate_limit_per_minute: int = 60
    # Sentry is initialised only when a DSN is provided (docs/SETUP.md).
    sentry_dsn: str | None = None

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def manifest_path(self) -> Path:
        return self.data_path.parent / "manifest.json"

    @property
    def country_correlations_file(self) -> Path:
        return (
            self.country_correlations_path or self.data_path.parent / "country_correlations.parquet"
        )
