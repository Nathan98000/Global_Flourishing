"""Change and US States as files (ADR-0035): each file is the API's own
answer to the request its page makes, and the index lists them all."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from flourish_api import static_views
from flourish_api.data import DataStore
from flourish_api.schemas import EstimateResponse
from flourish_pipeline.aggregate import export_static
from flourish_stats import SERVING_POLICY

#: A 0–10 scale, a categorical item, a three-wave item and a score.
OUTCOMES = ("HAPPY", "ATTEND_SVCS", "BALANCE", "sfi")


def build(synthetic_data_dir: Path, store: DataStore, out: Path) -> tuple[int, list[str]]:
    export_static(
        synthetic_data_dir / "flourish.duckdb",
        out,
        data_version=store.data_version,
        only=OUTCOMES,
    )
    return static_views.write(store, out, SERVING_POLICY, only=OUTCOMES)


@pytest.fixture(scope="module")
def tier(
    synthetic_data_dir: Path, store: DataStore, tmp_path_factory: pytest.TempPathFactory
) -> Path:
    out = tmp_path_factory.mktemp("tier")
    build(synthetic_data_dir, store, out)
    return out


def entries(tier: Path) -> list[dict[str, Any]]:
    index = json.loads((tier / "index.json").read_text())
    return [entry for entry in index["files"] if entry.get("kind") in static_views.KINDS]


def request_of(entry: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """The page's own request for what the file holds."""
    outcome = {"outcome": entry["outcome"]}
    if entry["kind"] == "change":
        earlier, *via, later = entry["waves"]
        params = {**outcome, "from": earlier, "to": later, "by": "country_code"}
        return "/v1/change", {**params, "via": via[0]} if via else params
    params = {**outcome, "wave": entry["wave"], "stat": entry["stat"]}
    if entry["kind"] == "states":
        return "/v1/states", params
    return "/v1/aggregate", {**params, "scope": "us_state"}


def assert_same(mine: Any, theirs: Any, where: str) -> None:
    """Equal but for a float's last digits: sums run in whatever order the
    frame's groups come out, here as in the pipeline's exporter."""
    if isinstance(mine, float) and isinstance(theirs, float):
        assert mine == pytest.approx(theirs, rel=1e-9, abs=1e-12), where
    elif isinstance(mine, dict):
        assert mine.keys() == theirs.keys(), where
        for key, value in mine.items():
            assert_same(value, theirs[key], f"{where} {key}")
    elif isinstance(mine, list):
        assert len(mine) == len(theirs), where
        for index, (left, right) in enumerate(zip(mine, theirs, strict=True)):
            assert_same(left, right, f"{where}[{index}]")
    else:
        assert mine == theirs, where


def test_every_file_is_the_apis_own_answer(tier: Path, client: TestClient) -> None:
    listed = entries(tier)
    assert {entry["kind"] for entry in listed} == set(static_views.KINDS)
    for entry in listed:
        path, params = request_of(entry)
        served = client.get(path, params=params)
        assert served.status_code == 200, entry["path"]
        written = EstimateResponse.model_validate_json((tier / entry["path"]).read_text())
        answered = EstimateResponse.model_validate(served.json())
        assert_same(written.model_dump(), answered.model_dump(), entry["path"])
        assert entry["rows"] == len(written.rows)


def test_the_views_the_pages_ask_for(tier: Path) -> None:
    paths = {entry["path"] for entry in entries(tier)}
    assert "v1/HAPPY/change/Y1-Y2.json" in paths
    assert "v1/BALANCE/change/Y1-MY-Y2.json" in paths
    assert "v1/HAPPY/Y1/us_state/mean_by-state.json" in paths
    assert "v1/HAPPY/Y1/us_state/mean_overall.json" in paths
    # Median where the page offers it: numeric scales, never a share's.
    assert "v1/HAPPY/Y2/us_state/quantile_by-state.json" in paths
    assert "v1/ATTEND_SVCS/Y1/us_state/proportion_by-state.json" in paths
    assert not any(path.startswith("v1/ATTEND_SVCS") and "quantile" in path for path in paths)


def test_the_index_lists_every_file_once(tier: Path) -> None:
    index = json.loads((tier / "index.json").read_text())
    listed = [entry["path"] for entry in index["files"]]
    on_disk = {path.relative_to(tier).as_posix() for path in tier.glob("v1/**/*.json")}
    assert listed == sorted(on_disk)
    assert index["file_count"] == len(listed)


def test_a_second_run_changes_nothing_and_drops_what_is_no_longer_made(
    synthetic_data_dir: Path, store: DataStore, tmp_path: Path
) -> None:
    first = build(synthetic_data_dir, store, tmp_path)
    before = {path: json.loads(path.read_text()) for path in tmp_path.glob("**/*.json")}
    assert static_views.write(store, tmp_path, SERVING_POLICY, only=OUTCOMES) == first
    after = {path: json.loads(path.read_text()) for path in tmp_path.glob("**/*.json")}
    assert after.keys() == before.keys()
    for path, payload in after.items():
        assert_same(payload, before[path], path.name)
    static_views.write(store, tmp_path, SERVING_POLICY, only=("HAPPY",))
    assert {entry["outcome"] for entry in entries(tmp_path)} == {"HAPPY"}
    assert not (tmp_path / "v1/sfi/change/Y1-Y2.json").exists()


def test_what_the_api_refuses_is_named_not_written(
    synthetic_data_dir: Path, store: DataStore, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(static_views, "MEDIAN_SCALE_TYPES", frozenset({"ordinal"}))
    _, refused = build(synthetic_data_dir, store, tmp_path)
    assert "v1/ATTEND_SVCS/Y1/us_state/quantile_by-state.json" in refused
    assert not any((tmp_path / path).exists() for path in refused)


def test_a_tier_from_other_data_is_left_alone(
    synthetic_data_dir: Path, store: DataStore, tmp_path: Path
) -> None:
    build(synthetic_data_dir, store, tmp_path)
    index = json.loads((tmp_path / "index.json").read_text())
    (tmp_path / "index.json").write_text(json.dumps({**index, "data_version": "other"}))
    with pytest.raises(ValueError, match="run `make data`"):
        static_views.write(store, tmp_path, SERVING_POLICY, only=OUTCOMES)
    assert (tmp_path / "v1/HAPPY/change/Y1-Y2.json").exists()


def test_without_data_the_command_says_so(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("FA_DATA_PATH", str(tmp_path / "nowhere.duckdb"))
    assert static_views.main([]) == 1
    assert "run `make data`" in capsys.readouterr().err
