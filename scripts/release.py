"""Publish the site from this computer (ADR-0035): `make deploy TAG=vX.Y.Z`.

The precomputed files (`data/static/`) are study results, so they are not
in this public repository; the computer that ran `make data` is the only
place that has both them and the code. So the release runs here:

1. refuse unless `main` is clean and in step with GitHub, and the tag new;
2. refuse unless `data/static/` is exactly what the exporters wrote —
   every listed file there, nothing else there, all of one data build —
   so nothing but calculated results can be published;
3. refuse unless Cloudflare is signed in (`npx wrangler@4 login`, or
   CLOUDFLARE_API_TOKEN);
4. build the web app and put the files beside it;
5. publish to Cloudflare Pages, and read the published copy back;
6. tag the commit and push the tag, so a tag always names what went live.

`make deploy-check` stops after step 4 and publishes nothing. The site is
built for the live data service API_BASE_URL names — in the environment,
or in `.env.release`, where `make service` notes it (ADR-0036) — once the
service answers with the same data as the files; with none named, or
API_BASE_URL=none, the site is built to ask for none.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
TIER = REPO_ROOT / "data" / "static"
DIST = REPO_ROOT / "apps" / "web" / "dist"
#: Where `make service` notes the live service's address; git-ignored.
ENV_FILE = REPO_ROOT / ".env.release"
WRANGLER = "wrangler@4"
NODE_MAJOR = 22
#: Where a newer Node may be when the shell's is too old for Wrangler.
NODE_HOMES = ("/opt/homebrew/bin", "/usr/local/bin")

#: How long the site waits for the service to wake before it says offline.
WAKE_MS = 30_000

#: Cloudflare Pages' free limits: files in a site, bytes in a file.
MAX_FILES = 20_000
MAX_BYTES = 25 * 1024 * 1024

#: The files of the tier beside `v1/`, and the kinds its index must list
#: (None: the pipeline's estimates).
CATALOG_FILES = {"index.json", "meta.json", "variables.json"}
KINDS = {None, "variable", "change", "states", "states_overall"}

#: What the web build makes, by extension: anything else is refused.
WEB_TYPES = {".html", ".js", ".css", ".svg", ".png", ".woff2", ".json", ".txt", ""}


class ReleaseError(Exception):
    """A reason not to publish, in words."""


def tier_problems(tier: Path, data_version: str) -> list[str]:
    """Why `tier` is not exactly one data build's exported results."""
    index_file = tier / "index.json"
    if not index_file.exists():
        return [f"{tier} has no index.json: run `make data`"]
    index: dict[str, Any] = json.loads(index_file.read_text())
    problems: list[str] = []
    if index["data_version"] != data_version:
        problems.append(
            f"the files are of data {index['data_version']}, the build is "
            f"{data_version}: run `make data`"
        )
    missing_kinds = KINDS - {entry.get("kind") for entry in index["files"]}
    if missing_kinds:
        problems.append("Change and US States have no files: run `make static-views`")
    listed = {entry["path"] for entry in index["files"]} | CATALOG_FILES
    found = {
        path.relative_to(tier).as_posix(): path
        for path in tier.rglob("*")
        if path.is_file() and path.name != ".DS_Store"
    }
    for what, names in (
        ("listed but missing", listed - found.keys()),
        ("not one of the exporters' files", found.keys() - listed),
        ("over 25 MB", {name for name, path in found.items() if path.stat().st_size > MAX_BYTES}),
        ("a link, not a file", {name for name, path in found.items() if path.is_symlink()}),
    ):
        if names:
            some = ", ".join(sorted(names)[:3])
            problems.append(f"{len(names)} {what} ({some}{', …' if len(names) > 3 else ''})")
    return problems


def site_problems(dist: Path) -> list[str]:
    """Why the built site, its data files aside, should not be published."""
    files = [path for path in dist.rglob("*") if path.is_file()]
    problems: list[str] = []
    if len(files) > MAX_FILES:
        problems.append(f"{len(files):,} files, over Cloudflare's {MAX_FILES:,}")
    odd = [
        path.relative_to(dist).as_posix() for path in files if path.suffix.lower() not in WEB_TYPES
    ]
    if odd:
        problems.append(f"files a website does not need: {', '.join(sorted(odd)[:3])}")
    return problems


def run(command: Sequence[str], env: Mapping[str, str] | None = None) -> None:
    result = subprocess.run(command, cwd=REPO_ROOT, env=env, check=False)
    if result.returncode != 0:
        raise ReleaseError(f"`{' '.join(command)}` failed")


def output(command: Sequence[str], env: Mapping[str, str] | None = None) -> tuple[int, str]:
    result = subprocess.run(
        command, cwd=REPO_ROOT, env=env, check=False, capture_output=True, text=True
    )
    return result.returncode, (result.stdout + result.stderr).strip()


def git(*arguments: str) -> str:
    code, text = output(["git", *arguments])
    if code != 0:
        raise ReleaseError(f"`git {' '.join(arguments)}` failed: {text}")
    return text


def check_main() -> None:
    """What goes out is `main`, committed and on GitHub."""
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if branch != "main":
        raise ReleaseError(f"on '{branch}': releases are cut from main")
    if git("status", "--porcelain"):
        raise ReleaseError("there are changes not committed yet")
    git("fetch", "--tags", "origin", "main")
    if git("rev-parse", "HEAD") != git("rev-parse", "origin/main"):
        raise ReleaseError("main here and main on GitHub differ")


def check_git(tag: str) -> None:
    if not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ReleaseError(f"'{tag}' is not a version like v1.2.3")
    check_main()
    if git("tag", "--list", tag):
        raise ReleaseError(f"{tag} already exists")


def node_env() -> dict[str, str]:
    """The environment with a Node new enough for Wrangler first on PATH."""
    paths = ["", *NODE_HOMES]
    for home in paths:
        env = dict(os.environ)
        if home:
            env["PATH"] = f"{home}{os.pathsep}{env['PATH']}"
        node = shutil.which("node", path=env["PATH"])
        if node is None:
            continue
        match = re.match(r"v(\d+)\.", output([node, "--version"])[1])
        if match and int(match[1]) >= NODE_MAJOR:
            return env
    raise ReleaseError(f"Node {NODE_MAJOR} or newer is needed: `brew install node`")


def check_sign_in(env: Mapping[str, str]) -> None:
    code, text = output(["npx", "--yes", WRANGLER, "whoami"], env)
    if code != 0 or "not authenticated" in text.lower() or "not logged in" in text.lower():
        # With the Node this script found, when the shell's own is too old.
        found = env["PATH"].split(os.pathsep)[0]
        node = f"PATH={found}:$PATH " if env["PATH"] != os.environ["PATH"] else ""
        raise ReleaseError(
            f"Cloudflare is not signed in: run `{node}npx {WRANGLER} login`, then try again"
        )


def service_address(env_file: Path = ENV_FILE) -> str:
    """The live service the site is to be built for, or `none`."""
    if named := os.environ.get("API_BASE_URL"):
        return named.rstrip("/")
    lines = env_file.read_text().splitlines() if env_file.exists() else []
    noted = [line.split("=", 1)[1].strip() for line in lines if line.startswith("API_BASE_URL=")]
    return noted[-1].rstrip("/") if noted and noted[-1] else "none"


def service_health(url: str) -> dict[str, Any] | None:
    """What the service says of itself; None when it does not answer."""
    request = urllib.request.Request(f"{url}/health", headers={"User-Agent": "release-check"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.load(response)
    except (OSError, ValueError):
        return None


def service_problems(url: str, data_version: str, tries: int = 8) -> list[str]:
    """Why a site should not be built for the service at `url`, which may
    have to wake first."""
    for attempt in range(tries):
        if attempt:
            time.sleep(5)
        health = service_health(url)
        if health is not None:
            break
    else:
        return [f"{url} does not answer (API_BASE_URL=none builds the site without it)"]
    if health.get("data") != "ok":
        return [f"{url} has no data: run `make service`"]
    if health.get("data_version") != data_version:
        return [
            f"{url} serves data {health.get('data_version')}, the files are {data_version}: "
            "run `make service`"
        ]
    return []


def build(env: Mapping[str, str], service: str) -> None:
    web = {**env, "VITE_API_BASE_URL": service, "VITE_API_WAKE_MS": str(WAKE_MS)}
    run(["pnpm", "-C", "apps/web", "build"], web)
    run(["pnpm", "-C", "apps/web", "budget"], web)
    # Whatever `public/data` held (the tests' made-up files, perhaps) goes:
    # the site ships the tier checked above.
    shutil.rmtree(DIST / "data", ignore_errors=True)
    shutil.copytree(TIER, DIST / "data", ignore=shutil.ignore_patterns(".DS_Store"))
    for stray in DIST.rglob(".DS_Store"):
        stray.unlink()


def publish(env: Mapping[str, str]) -> str:
    """Publish the site; the address of this very deployment."""
    project = os.environ.get("CF_PAGES_PROJECT") or "flourish-atlas"
    command = ["npx", "--yes", WRANGLER, "pages", "deploy", str(DIST)]
    command += [f"--project-name={project}", "--branch=main"]
    code, text = output(command, env)
    print(text)
    addresses = re.findall(r"https://[\w.-]+\.pages\.dev", text)
    if code != 0 or not addresses:
        raise ReleaseError("Cloudflare did not publish the site; nothing was tagged")
    return addresses[0]


def read_back(site: str, tier: Path) -> None:
    """The published copy holds this data, the pages' new files included."""
    index: dict[str, Any] = json.loads((tier / "index.json").read_text())
    samples = {"index.json"} | {
        next(entry["path"] for entry in index["files"] if entry.get("kind") == kind)
        for kind in KINDS
    }
    for name in sorted(samples):
        wanted = json.loads((tier / name).read_text())
        for attempt in range(6):
            try:
                request = urllib.request.Request(
                    f"{site}/data/{name}", headers={"User-Agent": "release-check"}
                )
                with urllib.request.urlopen(request, timeout=20) as response:
                    if json.load(response) == wanted:
                        break
            except (OSError, ValueError):
                pass
            time.sleep(5 * (attempt + 1))
        else:
            raise ReleaseError(
                f"published, but {site}/data/{name} is not right; nothing was tagged"
            )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Publish the site from this computer (ADR-0035).")
    parser.add_argument("tag", nargs="?", help="the version to publish, like v1.2.3")
    parser.add_argument("--check", action="store_true", help="check and build; publish nothing")
    args = parser.parse_args(argv)
    if not args.check and not args.tag:
        parser.error("name the version: make deploy TAG=vX.Y.Z")
    try:
        if not args.check:
            check_git(args.tag)
        manifest = json.loads((REPO_ROOT / "data" / "manifest.json").read_text())
        problems = tier_problems(TIER, manifest["data_version"])
        if problems:
            raise ReleaseError("data/static is not ready:\n  - " + "\n  - ".join(problems))
        service = service_address()
        print(f"release: live data service: {service}")
        if service != "none":
            problems = service_problems(service, manifest["data_version"])
            if problems:
                raise ReleaseError("the live service is not ready:\n  - " + "\n  - ".join(problems))
        env = node_env()
        if not args.check:
            check_sign_in(env)
        build(env, service)
        if problems := site_problems(DIST):
            raise ReleaseError("the built site is not ready:\n  - " + "\n  - ".join(problems))
        files = sum(1 for path in DIST.rglob("*") if path.is_file())
        print(f"release: {files:,} files ready in {DIST.relative_to(REPO_ROOT)}")
        if args.check:
            print("release: checked and built; nothing published")
            return 0
        site = publish(env)
        read_back(site, TIER)
        git("tag", "-a", args.tag, "-m", f"Release {args.tag}")
        git("push", "origin", args.tag)
    except ReleaseError as reason:
        print(f"release: stopped — {reason}", file=sys.stderr)
        return 1
    print(f"release: {args.tag} is live and checked ({site})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
