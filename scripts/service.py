"""Put the live data service on Railway from this computer (ADR-0036):
`make service`.

The service answers what no file does — Correlates, the Atlas's Median,
Segments' second split — and carries the built database, which holds each
respondent's answers. So, like a release (`scripts/release.py`), it goes
out from the computer that has the data, never through GitHub:

1. refuse unless `main` is clean and in step with GitHub, and the
   database and `data/static/` are of one data build;
2. copy exactly what the image is built from into an empty folder — the
   code, the lock file, and the three data files — and refuse anything else;
3. refuse unless Railway is signed in and a service is linked;
4. set how Railway runs it (the health check, asleep when idle), who may
   ask it (the site's address) and which commit it is; upload the folder,
   and wait for Railway to build and start it;
5. read `/health` back: this commit, this data;
6. note its address in `.env.release` (git-ignored), where the next
   `make deploy` finds it.

`make service-check` stops after step 2 and uploads nothing.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from release import (
    ENV_FILE,
    REPO_ROOT,
    TIER,
    ReleaseError,
    check_main,
    git,
    node_env,
    output,
    run,
    service_health,
    service_problems,
)

DATA = REPO_ROOT / "data"
RAILWAY = "@railway/cli@5"
DEFAULT_ORIGIN = "https://flourish-atlas.pages.dev"

#: How Railway runs the service. (Its settings file, railway.json, is not
#: read for a service made since December 2026.)
DEPLOY = {"healthcheckPath": "/health", "sleepApplication": True}

#: What the image is built from, by its place in the folder; the tests and
#: R parity files stay behind. Railway builds the Dockerfile it finds at
#: the top, so `infra/Dockerfile` goes there.
DOCKERFILE = "Dockerfile"
CODE = (
    "pyproject.toml",
    "uv.lock",
    "pipeline/pyproject.toml",
    "services/api/pyproject.toml",
    "services/api/src",
    "stats/pyproject.toml",
    "stats/src",
)
DATA_FILES = ("flourish.duckdb", "manifest.json", "country_correlations.parquet")
STAGE = "infra/data-stage"


def stage(folder: Path, root: Path = REPO_ROOT, data: Path = DATA) -> None:
    """Copy what the image needs into `folder`, laid out as the repository."""
    for name in CODE:
        source, target = root / name, folder / name
        if not source.exists():
            raise ReleaseError(f"{name} is missing")
        target.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(source, target, ignore=shutil.ignore_patterns("__pycache__", ".*"))
        else:
            shutil.copyfile(source, target)
    shutil.copyfile(root / "infra" / "Dockerfile", folder / DOCKERFILE)
    (folder / STAGE).mkdir(parents=True)
    for name in DATA_FILES:
        if not (data / name).exists():
            how = "country-correlations" if name.startswith("country") else "data"
            raise ReleaseError(f"data/{name} is missing: run `make {how}`")
        shutil.copyfile(data / name, folder / STAGE / name)


def stage_problems(folder: Path) -> list[str]:
    """Whatever is in `folder` beside the code and the data files."""
    wanted = {f"{STAGE}/{name}" for name in DATA_FILES}
    odd = [
        name
        for path in folder.rglob("*")
        if path.is_file()
        and (name := path.relative_to(folder).as_posix()) not in wanted
        and name not in {*CODE, DOCKERFILE}
        and path.suffix not in {".py", ".typed"}
    ]
    return [f"{name} is not part of the service" for name in sorted(odd)]


def railway(env: Mapping[str, str], *arguments: str, given: str = "") -> str:
    """Railway's answer to a command (`given`: what it reads as its input)."""
    result = subprocess.run(
        ["npx", "--yes", RAILWAY, *arguments],
        cwd=REPO_ROOT,
        env=env,
        input=given,
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        text = (result.stdout + result.stderr).strip()
        raise ReleaseError(f"`railway {' '.join(arguments[:2])}` failed: {text}")
    return result.stdout


def json_in(text: str) -> Any:
    """The JSON in an answer, after the lines (`> …`) printed before it."""
    start = min((at for at in (text.find("{"), text.find("[")) if at >= 0), default=-1)
    return json.JSONDecoder().raw_decode(text[start:])[0] if start >= 0 else None


def set_up(env: Mapping[str, str]) -> None:
    """Give the service the settings in `DEPLOY` it does not have yet."""
    services = json_in(railway(env, "environment", "config", "--json")).get("services", {})
    if len(services) != 1:
        raise ReleaseError(f"the Railway project has {len(services)} services, not one")
    [(service, now)] = services.items()
    deploy = now.get("deploy", {})
    missing = {key: value for key, value in DEPLOY.items() if deploy.get(key) != value}
    if missing:
        change = json.dumps({"services": {service: {"deploy": missing}}})
        railway(env, "environment", "edit", "--json", "-m", "how it runs", given=change)


def check_sign_in(env: Mapping[str, str]) -> None:
    code, _ = output(["npx", "--yes", RAILWAY, "whoami"], env)
    if code != 0:
        raise ReleaseError(f"Railway is not signed in: run `npx {RAILWAY} login`, then try again")


def first_domain(answer: Any) -> str | None:
    """The first address in whatever shape `railway domain … --json` gives."""
    if isinstance(answer, str):
        host = answer.removeprefix("https://").strip("/")
        return f"https://{host}" if host.endswith(".up.railway.app") else None
    children: Sequence[Any] = ()
    if isinstance(answer, dict):
        children = list(answer.values())
    elif isinstance(answer, list):
        children = answer
    return next((found for child in children if (found := first_domain(child))), None)


def address(env: Mapping[str, str]) -> str:
    """The service's public address, made the first time."""
    for arguments in (("domain", "list", "--json"), ("domain", "--json")):
        if found := first_domain(json_in(railway(env, *arguments))):
            return found
    raise ReleaseError("Railway gave the service no address")


def wait_for(url: str, commit: str, seconds: int = 180) -> dict[str, Any]:
    """`/health` once the new build is the one answering."""
    until = time.monotonic() + seconds
    while True:
        health = service_health(url)
        if health is not None and health.get("git_sha") == commit:
            return health
        if time.monotonic() > until:
            raise ReleaseError(f"{url}/health does not answer as this commit: {health}")
        time.sleep(5)


def remember(url: str, env_file: Path = ENV_FILE) -> None:
    lines = env_file.read_text().splitlines() if env_file.exists() else []
    kept = [line for line in lines if not line.startswith("API_BASE_URL=")]
    env_file.write_text("\n".join([*kept, f"API_BASE_URL={url}"]) + "\n")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Put the live data service on Railway (ADR-0036).")
    parser.add_argument("--check", action="store_true", help="gather and check; upload nothing")
    args = parser.parse_args(argv)
    try:
        if not args.check:
            check_main()
        version = json.loads((DATA / "manifest.json").read_text())["data_version"]
        if json.loads((TIER / "index.json").read_text())["data_version"] != version:
            raise ReleaseError("data/static is of another data build: run `make data`")
        with tempfile.TemporaryDirectory(prefix="flourish-service-") as name:
            folder = Path(name)
            stage(folder)
            if problems := stage_problems(folder):
                raise ReleaseError("not only the service:\n  - " + "\n  - ".join(problems))
            files = [path for path in folder.rglob("*") if path.is_file()]
            size = sum(path.stat().st_size for path in files) / 1024**2
            print(f"service: {len(files)} files, {size:.0f} MB, data {version}")
            if args.check:
                print("service: gathered and checked; nothing uploaded")
                return 0
            env = node_env()
            check_sign_in(env)
            set_up(env)
            commit = git("rev-parse", "HEAD")
            origin = os.environ.get("WEB_ORIGIN") or DEFAULT_ORIGIN
            settings = ("FA_ENV=prod", f"FA_CORS_ORIGINS={origin}", f"FA_GIT_SHA={commit}")
            railway(env, "variable", "set", *settings, "--skip-deploys")
            url = address(env)
            # The folder is all of it: nothing in it is to be ignored.
            upload = ["up", str(folder), "--path-as-root", "--no-gitignore", "--ci"]
            run(["npx", "--yes", RAILWAY, *upload], env)
        wait_for(url, commit)
        if problems := service_problems(url, version):
            raise ReleaseError("the service is up, but:\n  - " + "\n  - ".join(problems))
        remember(url)
    except ReleaseError as reason:
        print(f"service: stopped — {reason}", file=sys.stderr)
        return 1
    print(f"service: {url} is up and checked; `make deploy TAG=vX.Y.Z` now builds the site for it")
    return 0


if __name__ == "__main__":
    sys.exit(main())
