"""`scripts/release.py` publishes calculated results and nothing else
(ADR-0035): what it refuses, before anything is built or sent."""

import importlib.util
import json
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "release.py"
VERSION = "test.1"


@pytest.fixture(scope="module")
def release() -> ModuleType:
    spec = importlib.util.spec_from_file_location("release_script", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def tier(tmp_path: Path) -> Path:
    files: list[dict[str, Any]] = [
        {"path": "v1/HAPPY/Y1/mean_by-country_code.json"},
        {"path": "v1/HAPPY/variable.json", "kind": "variable"},
        {"path": "v1/HAPPY/change/Y1-Y2.json", "kind": "change"},
        {"path": "v1/HAPPY/Y1/us_state/mean_by-state.json", "kind": "states"},
        {"path": "v1/HAPPY/Y1/us_state/mean_overall.json", "kind": "states_overall"},
    ]
    for name in ["meta.json", "variables.json", *(str(entry["path"]) for entry in files)]:
        target = tmp_path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("{}\n")
    (tmp_path / "index.json").write_text(json.dumps({"data_version": VERSION, "files": files}))
    return tmp_path


def test_exactly_the_exporters_files_pass(release: ModuleType, tier: Path) -> None:
    (tier / ".DS_Store").write_bytes(b"x")
    assert release.tier_problems(tier, VERSION) == []


@pytest.mark.parametrize("name", ["respondents.parquet", "v1/HAPPY/rows.csv", "v1/extra.json"])
def test_anything_else_in_the_folder_stops_it(release: ModuleType, tier: Path, name: str) -> None:
    (tier / name).write_text("x")
    [problem] = release.tier_problems(tier, VERSION)
    assert "not one of the exporters' files" in problem and name in problem


def test_a_missing_file_another_build_or_no_change_files_stops_it(
    release: ModuleType, tier: Path
) -> None:
    (tier / "v1/HAPPY/change/Y1-Y2.json").unlink()
    assert "listed but missing" in release.tier_problems(tier, VERSION)[0]
    assert "run `make data`" in release.tier_problems(tier, "test.2")[0]
    index = json.loads((tier / "index.json").read_text())
    index["files"] = index["files"][:2]
    (tier / "index.json").write_text(json.dumps(index))
    assert any("make static-views" in text for text in release.tier_problems(tier, VERSION))
    assert "no index.json" in release.tier_problems(tier / "v1", VERSION)[0]


def test_a_link_out_of_the_folder_stops_it(release: ModuleType, tier: Path, tmp_path: Path) -> None:
    (tier / "meta.json").unlink()
    (tier / "meta.json").symlink_to(tier / "variables.json")
    assert any("a link, not a file" in text for text in release.tier_problems(tier, VERSION))


def test_the_built_site_holds_only_web_files(release: ModuleType, tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("")
    (tmp_path / "_redirects").write_text("")
    assert release.site_problems(tmp_path) == []
    (tmp_path / "flourish.duckdb").write_text("")
    [problem] = release.site_problems(tmp_path)
    assert "flourish.duckdb" in problem


def test_a_release_needs_a_version(release: ModuleType, capsys: pytest.CaptureFixture[str]) -> None:
    assert release.main(["next"]) == 1
    assert "not a version like v1.2.3" in capsys.readouterr().err
    with pytest.raises(SystemExit):
        release.main([])
