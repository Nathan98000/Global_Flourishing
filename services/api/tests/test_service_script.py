"""`scripts/service.py` sends Railway the service and nothing else, and a
release builds the site for a service that serves the same data (ADR-0036)."""

import importlib
import json
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[3]
URL = "https://service.test"


@pytest.fixture()
def service(monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    return importlib.import_module("service")


@pytest.fixture()
def release(service: ModuleType) -> ModuleType:
    return importlib.import_module("release")


@pytest.fixture()
def data(tmp_path: Path) -> Path:
    folder = tmp_path / "data"
    folder.mkdir()
    for name in ("flourish.duckdb", "manifest.json", "country_correlations.parquet"):
        (folder / name).write_text("{}")
    # What a data folder also holds, and the service has no use for.
    (folder / "respondents.parquet").write_text("x")
    return folder


def test_the_folder_is_the_service_and_its_three_data_files(
    service: ModuleType, data: Path, tmp_path: Path
) -> None:
    folder = tmp_path / "stage"
    service.stage(folder, data=data)
    assert service.stage_problems(folder) == []
    sent = {path.relative_to(folder).as_posix() for path in folder.rglob("*") if path.is_file()}
    assert {name for name in sent if "data-stage" in name} == {
        "infra/data-stage/flourish.duckdb",
        "infra/data-stage/manifest.json",
        "infra/data-stage/country_correlations.parquet",
    }
    # Railway builds the Dockerfile at the top of what it is sent.
    assert {"Dockerfile", "uv.lock"} <= sent
    assert "services/api/src/flourish_api/main.py" in sent
    assert not any("tests/" in name or "verify/" in name for name in sent)


def test_everything_the_image_copies_is_in_the_folder(
    service: ModuleType, data: Path, tmp_path: Path
) -> None:
    folder = tmp_path / "stage"
    service.stage(folder, data=data)
    for line in (ROOT / "infra" / "Dockerfile").read_text().splitlines():
        if line.startswith("COPY ") and "--from" not in line:
            for source in line.split()[1:-1]:
                assert (folder / source).exists(), line


@pytest.mark.parametrize("name", ["respondents.parquet", "services/api/src/rows.csv", ".env"])
def test_anything_else_in_the_folder_stops_it(
    service: ModuleType, data: Path, tmp_path: Path, name: str
) -> None:
    folder = tmp_path / "stage"
    service.stage(folder, data=data)
    (folder / name).write_text("x")
    assert service.stage_problems(folder) == [f"{name} is not part of the service"]


def test_a_missing_data_file_says_how_to_make_it(
    service: ModuleType, release: ModuleType, data: Path, tmp_path: Path
) -> None:
    (data / "country_correlations.parquet").unlink()
    with pytest.raises(release.ReleaseError, match="make country-correlations"):
        service.stage(tmp_path / "stage", data=data)


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        ({"domain": "https://a-b.up.railway.app"}, "https://a-b.up.railway.app"),
        (
            {"domains": [{"id": "x", "domain": "a-b.up.railway.app"}]},
            "https://a-b.up.railway.app",
        ),
        ({"domains": []}, None),
    ],
)
def test_the_address_is_found_in_railways_answer(
    service: ModuleType, answer: Any, expected: str | None
) -> None:
    assert service.first_domain(answer) == expected


def test_the_address_is_noted_and_the_next_release_finds_it(
    service: ModuleType, release: ModuleType, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("API_BASE_URL", raising=False)
    noted = tmp_path / ".env.release"
    assert release.service_address(noted) == "none"
    noted.write_text("OTHER=1\nAPI_BASE_URL=https://old.test\n")
    service.remember(URL, noted)
    assert noted.read_text() == f"OTHER=1\nAPI_BASE_URL={URL}\n"
    assert release.service_address(noted) == URL
    # The environment has the last word, `none` included.
    monkeypatch.setenv("API_BASE_URL", "none")
    assert release.service_address(noted) == "none"


@pytest.mark.parametrize(
    ("answers", "problem"),
    [
        ([None, None, {"data": "ok", "data_version": "v1"}], None),
        ([None], "does not answer"),
        ([{"data": "absent", "data_version": None}], "has no data"),
        ([{"data": "ok", "data_version": "v0"}], "serves data v0, the files are v1"),
    ],
)
def test_a_release_waits_for_the_service_and_wants_the_same_data(
    release: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    answers: list[dict[str, Any] | None],
    problem: str | None,
) -> None:
    left = list(answers)
    monkeypatch.setattr(
        release, "service_health", lambda _url: left.pop(0) if len(left) > 1 else left[0]
    )
    monkeypatch.setattr(release.time, "sleep", lambda _seconds: None)
    found = release.service_problems(URL, "v1")
    assert (found == []) if problem is None else (problem in found[0])


@pytest.mark.parametrize(
    ("deploy", "sent"),
    [
        ({}, {"healthcheckPath": "/health", "sleepApplication": True}),
        ({"healthcheckPath": "/health"}, {"sleepApplication": True}),
        ({"healthcheckPath": "/health", "sleepApplication": True, "x": 1}, None),
    ],
)
def test_railway_is_told_only_the_settings_it_lacks(
    service: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    deploy: dict[str, Any],
    sent: dict[str, Any] | None,
) -> None:
    """A change starts a build on Railway, so none is sent for nothing."""
    given_to: list[str] = []

    def answer(_env: object, *arguments: str, given: str = "") -> str:
        if arguments[1] == "edit":
            given_to.append(given)
            return "{}"
        return "> Environment production\n" + json.dumps({"services": {"id": {"deploy": deploy}}})

    monkeypatch.setattr(service, "railway", answer)
    service.set_up({})
    if sent is None:
        assert given_to == []
    else:
        assert [json.loads(text) for text in given_to] == [{"services": {"id": {"deploy": sent}}}]


def test_a_project_with_other_services_is_left_alone(
    service: ModuleType, release: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "railway", lambda *_: '{"services": {"a": {}, "b": {}}}')
    with pytest.raises(release.ReleaseError, match="2 services, not one"):
        service.set_up({})
