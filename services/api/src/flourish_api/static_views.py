"""Change and US States, written as files (ADR-0035).

The pipeline's exporter (``flourish_pipeline.aggregate``) writes the views
by country. This one adds the two pages the live service used to answer,
to the same tier: ``python -m flourish_api.static_views`` (``make
static-views``; ``make data`` ends with it) asks the API's own query
layer and routes for every request those pages can make, and writes each
answer under ``data/static/v1/``:

- ``<outcome>/change/<Y1-Y2>.json`` — ``/v1/change`` by country, for
  every comparison of waves the question was asked in;
- ``<outcome>/<wave>/us_state/<stat>_by-state.json`` — ``/v1/states``;
- ``<outcome>/<wave>/us_state/<stat>_overall.json`` — the whole United
  States on the same state weight, which the states are read against.

``<stat>`` is the question's default statistic and, where the page offers
Median, ``quantile``. Because the answers are the routes' own, a file and
a live response cannot disagree; a request the query layer refuses (a
three-wave panel of a categorical item, say) is counted, not written.

The files hold estimates only — the same numbers ``/v1`` served to anyone
— never a respondent's row.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

from fastapi import HTTPException
from flourish_stats import SuppressionPolicy
from flourish_stats.averaging import COUNTRY
from flourish_stats.outcomes import default_stat

from flourish_api.config import Settings
from flourish_api.data import DataStore, VariableInfo
from flourish_api.queries import parse_aggregate_query, parse_change_query
from flourish_api.routes.aggregate import run_aggregate
from flourish_api.routes.change import run_change
from flourish_api.schemas import EstimateResponse

#: What the index calls these files (the pipeline's have ``kind`` null or
#: "variable").
KINDS = ("change", "states", "states_overall")

#: The comparisons the Change page can ask for: from, via, to.
COMPARISONS: tuple[tuple[str, str | None, str], ...] = (
    ("Y1", None, "Y2"),
    ("Y1", None, "MY"),
    ("MY", None, "Y2"),
    ("Y1", "MY", "Y2"),
)

#: The scale types whose page offers Median beside the default statistic.
MEDIAN_SCALE_TYPES = frozenset({"scale_0_10", "count"})


@dataclass(frozen=True)
class View:
    """One file: where it goes, what the index says of it, its answer
    (None when the query layer refuses the request)."""

    path: str
    entry: dict[str, Any]
    response: EstimateResponse | None


def _change_views(
    store: DataStore, info: VariableInfo, policy: SuppressionPolicy
) -> Iterator[View]:
    assert store.catalog is not None
    for earlier, via, later in COMPARISONS:
        waves = [wave for wave in (earlier, via, later) if wave is not None]
        if not set(waves) <= set(info.waves):
            continue
        try:
            query = parse_change_query(
                store.catalog,
                outcome=info.name,
                from_wave=earlier,
                to_wave=later,
                via=via,
                by=[COUNTRY],
                filters=[],
                scope="global",
                rect=False,
                include=[],
            )
            response = run_change(store, query, policy)
        except HTTPException:
            response = None
        yield View(
            f"v1/{info.name}/change/{'-'.join(waves)}.json",
            {"kind": "change", "outcome": info.name, "waves": waves},
            response,
        )


def _state_views(store: DataStore, info: VariableInfo, policy: SuppressionPolicy) -> Iterator[View]:
    assert store.catalog is not None
    stats = [default_stat(info.scale_type)]
    if info.scale_type in MEDIAN_SCALE_TYPES:
        stats.append("quantile")
    for wave in info.waves:
        for stat in stats:
            for kind, stem, groups in (
                ("states", "by-state", ["state"]),
                ("states_overall", "overall", list[str]()),
            ):
                try:
                    query = parse_aggregate_query(
                        store.catalog,
                        outcome=info.name,
                        stat=stat,
                        wave=wave,
                        by=groups,
                        filters=[],
                        scope="us_state",
                        oriented=False,
                        p=None,
                    )
                    response = run_aggregate(store, query, policy)
                except HTTPException:
                    response = None
                yield View(
                    f"v1/{info.name}/{wave}/us_state/{stat}_{stem}.json",
                    {"kind": kind, "outcome": info.name, "wave": wave, "stat": stat},
                    response,
                )


def views(
    store: DataStore, policy: SuppressionPolicy, only: Sequence[str] | None = None
) -> Iterator[View]:
    """Every view of the two pages (``only``: just these questions)."""
    assert store.catalog is not None
    for name in store.catalog.outcome_names:
        info = store.catalog.outcome(name)
        if info is None or (only is not None and name not in only):
            continue
        yield from _change_views(store, info, policy)
        yield from _state_views(store, info, policy)


def _dump(target: Path, payload: object) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
    target.write_text(text + "\n")


def write(
    store: DataStore,
    static_dir: Path,
    policy: SuppressionPolicy,
    only: Sequence[str] | None = None,
) -> tuple[int, list[str]]:
    """Write the views beside the pipeline's files and list them in its
    index, replacing any earlier run's. Returns how many were written and
    the paths of those the query layer refused."""
    index_file = static_dir / "index.json"
    index = cast(dict[str, Any], json.loads(index_file.read_text()))
    if index["data_version"] != store.data_version:
        raise ValueError(
            f"{index_file} is for data {index['data_version']}, "
            f"the database for {store.data_version}: run `make data`"
        )
    listed = cast(list[dict[str, Any]], index["files"])
    for stale in [entry for entry in listed if entry.get("kind") in KINDS]:
        (static_dir / str(stale["path"])).unlink(missing_ok=True)
    files = [entry for entry in listed if entry.get("kind") not in KINDS]
    refused: list[str] = []
    written = 0
    for view in views(store, policy, only):
        if view.response is None:
            refused.append(view.path)
            continue
        # As the pipeline writes them: a row's unused sub-row keys left out.
        _dump(static_dir / view.path, view.response.model_dump(mode="json", exclude_unset=True))
        files.append({**view.entry, "path": view.path, "rows": len(view.response.rows)})
        written += 1
    index["files"] = sorted(files, key=lambda entry: str(entry["path"]))
    index["file_count"] = len(files)
    _dump(index_file, index)
    return written, refused


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Write Change and US States as files (ADR-0035).")
    parser.add_argument(
        "--out", type=Path, help="the static tier (default: static/ beside FA_DATA_PATH)"
    )
    args = parser.parse_args(argv)
    settings = Settings()
    store = DataStore(settings)
    static_dir: Path = args.out or settings.data_path.parent / "static"
    if not store.present or not (static_dir / "index.json").exists():
        print(
            f"flourish_api.static_views: needs {settings.data_path} and "
            f"{static_dir / 'index.json'} (run `make data`)",
            file=sys.stderr,
        )
        return 1
    policy = SuppressionPolicy(
        threshold=settings.suppression_threshold, flag_below=settings.suppression_flag_below
    )
    started = time.perf_counter()
    try:
        written, refused = write(store, static_dir, policy)
    finally:
        store.close()
    print(
        f"flourish_api.static_views: {written:,} files under {static_dir} "
        f"in {time.perf_counter() - started:.1f}s"
        + (f"; {len(refused)} requests the API refuses" if refused else "")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
