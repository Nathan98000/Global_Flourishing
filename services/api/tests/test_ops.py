"""ETag/LRU caching, rate limiting, access logs, Sentry gating."""

import asyncio
import logging
import threading
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from flourish_api.config import Settings
from flourish_api.main import create_app
from flourish_api.ops import TokenBucket, init_sentry

PARAMS = {"outcome": "HAPPY", "wave": "Y1", "by": "country_code"}


class TestCaching:
    def test_miss_then_hit_with_stable_etag(self, client: TestClient) -> None:
        first = client.get("/v1/aggregate", params=PARAMS)
        again = client.get("/v1/aggregate", params=PARAMS)
        assert again.headers["x-cache"] == "hit"
        assert first.headers["etag"] == again.headers["etag"]
        assert first.json() == again.json()
        # Every reuse revalidates: no fixed max-age, or a browser replays a
        # previous release's envelope shape for a day after a deploy.
        assert first.headers["cache-control"] == "public, no-cache"
        assert again.headers["cache-control"] == "public, no-cache"

    def test_if_none_match_returns_304_before_any_work(self, client: TestClient) -> None:
        etag = client.get("/v1/aggregate", params=PARAMS).headers["etag"]
        resp = client.get("/v1/aggregate", params=PARAMS, headers={"If-None-Match": etag})
        assert resp.status_code == 304
        assert resp.headers["etag"] == etag
        assert resp.content == b""

    def test_key_is_order_insensitive_but_value_sensitive(self, client: TestClient) -> None:
        a = client.get(
            "/v1/aggregate", params={"wave": "Y1", "outcome": "HAPPY", "by": "country_code"}
        )
        b = client.get(
            "/v1/aggregate", params={"by": "country_code", "outcome": "HAPPY", "wave": "Y1"}
        )
        assert a.headers["etag"] == b.headers["etag"]
        c = client.get("/v1/aggregate", params={**PARAMS, "wave": "Y2"})
        assert c.headers["etag"] != a.headers["etag"]

    def test_etag_changes_with_the_build(self, synthetic_data_dir: Path) -> None:
        # A release that changes a response's shape without a new data build
        # must not let a browser revalidate a body from the release before.
        def etag(sha: str) -> str:
            settings = Settings(data_path=synthetic_data_dir / "flourish.duckdb", git_sha=sha)
            response = TestClient(create_app(settings)).get("/v1/aggregate", params=PARAMS)
            return response.headers["etag"]

        assert etag("aaa111") == etag("aaa111")
        assert etag("aaa111") != etag("bbb222")

    def test_errors_are_not_cached(self, client: TestClient) -> None:
        resp = client.get("/v1/aggregate", params={"outcome": "NOPE", "wave": "Y1"})
        assert resp.status_code == 422
        assert "etag" not in resp.headers

    def test_csv_export_is_cached_with_disposition(self, client: TestClient) -> None:
        client.get("/v1/export.csv", params=PARAMS)
        again = client.get("/v1/export.csv", params=PARAMS)
        assert again.headers["x-cache"] == "hit"
        assert "content-disposition" in again.headers
        assert again.headers["content-type"].startswith("text/csv")

    def test_health_is_not_cached(self, client: TestClient) -> None:
        resp = client.get("/health")
        assert "etag" not in resp.headers

    def test_a_strong_form_of_the_tag_still_matches(self, client: TestClient) -> None:
        # A proxy may strip the W/ prefix; If-None-Match compares weakly.
        etag = client.get("/v1/aggregate", params=PARAMS).headers["etag"]
        assert etag.startswith('W/"')
        resp = client.get("/v1/aggregate", params=PARAMS, headers={"If-None-Match": etag[2:]})
        assert resp.status_code == 304


class TestCompression:
    """Gzip for 1 kB and up, when asked (ADR-0033); the ETag is weak and
    names the uncompressed body, so it survives the encoding."""

    def test_gzip_when_asked_none_when_not(self, client: TestClient) -> None:
        gz = client.get("/v1/aggregate", params=PARAMS, headers={"Accept-Encoding": "gzip"})
        assert gz.headers["content-encoding"] == "gzip"
        assert gz.headers["vary"] == "Accept-Encoding"
        plain = client.get("/v1/aggregate", params=PARAMS, headers={"Accept-Encoding": "identity"})
        assert "content-encoding" not in plain.headers
        assert plain.headers["vary"] == "Accept-Encoding"
        # httpx decodes the gzipped body: the same envelope, the same tag.
        assert gz.json() == plain.json()
        assert gz.headers["etag"] == plain.headers["etag"]
        assert gz.headers["etag"].startswith('W/"')

    def test_small_responses_go_uncompressed_with_vary(self, client: TestClient) -> None:
        resp = client.get(
            "/v1/aggregate",
            params={"outcome": "HAPPY", "wave": "Y1", "filter": "country_code:1"},
            headers={"Accept-Encoding": "gzip"},
        )
        assert len(resp.content) < 1024
        assert "content-encoding" not in resp.headers
        assert resp.headers["vary"] == "Accept-Encoding"

    def test_a_gzipped_client_gets_its_304(self, client: TestClient) -> None:
        headers = {"Accept-Encoding": "gzip"}
        etag = client.get("/v1/aggregate", params=PARAMS, headers=headers).headers["etag"]
        resp = client.get(
            "/v1/aggregate", params=PARAMS, headers={**headers, "If-None-Match": etag}
        )
        assert resp.status_code == 304
        assert resp.headers["etag"] == etag
        assert resp.headers["vary"] == "Accept-Encoding"
        assert resp.content == b""

    def test_a_cache_hit_is_gzipped_too(self, client: TestClient) -> None:
        headers = {"Accept-Encoding": "gzip"}
        client.get("/v1/aggregate", params=PARAMS, headers=headers)
        again = client.get("/v1/aggregate", params=PARAMS, headers=headers)
        assert again.headers["x-cache"] == "hit"
        assert again.headers["content-encoding"] == "gzip"


class TestTakingTurns:
    """One processor and 512 MB (ADR-0036): work is done a request at a
    time, and the same question asked by several at once is done once."""

    @pytest.mark.parametrize("at_once", [1, 3])
    def test_no_more_than_the_setting_are_computed_together(
        self, synthetic_data_dir: Path, at_once: int
    ) -> None:
        app = create_app(
            Settings(data_path=synthetic_data_dir / "flourish.duckdb", requests_at_once=at_once)
        )
        lock = threading.Lock()
        running, most, calls = 0, 0, 0

        @app.get("/v1/slow")
        def slow(q: int) -> int:  # pyright: ignore[reportUnusedFunction] — registered via decorator
            nonlocal running, most, calls
            with lock:
                running, calls = running + 1, calls + 1
                most = max(most, running)
            time.sleep(0.02)
            with lock:
                running -= 1
            return q

        async def ask() -> list[httpx.Response]:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                # Six different questions, each asked twice.
                return list(
                    await asyncio.gather(
                        *(client.get("/v1/slow", params={"q": n % 6}) for n in range(12))
                    )
                )

        answers = asyncio.run(ask())
        assert [answer.json() for answer in answers] == [n % 6 for n in range(12)]
        assert most == at_once
        if at_once == 1:
            assert calls == 6

    def test_a_failure_leaves_the_line_moving(self, client: TestClient) -> None:
        for _ in range(3):
            assert client.get("/v1/aggregate", params={"outcome": "NOPE"}).status_code == 422
        assert client.get("/v1/aggregate", params=PARAMS).status_code == 200


class TestRateLimit:
    @pytest.fixture()
    def prod_client(self, synthetic_data_dir: Path) -> TestClient:
        settings = Settings(
            env="prod",
            data_path=synthetic_data_dir / "flourish.duckdb",
            rate_limit_per_minute=3,
        )
        return TestClient(create_app(settings))

    def test_bucket_empties_then_429_with_retry_after(self, prod_client: TestClient) -> None:
        for _ in range(3):
            assert prod_client.get("/v1/meta").status_code == 200
        resp = prod_client.get("/v1/meta")
        assert resp.status_code == 429
        assert int(resp.headers["retry-after"]) >= 1

    def test_keyed_by_forwarded_for(self, prod_client: TestClient) -> None:
        for _ in range(3):
            prod_client.get("/v1/meta", headers={"X-Forwarded-For": "10.0.0.1"})
        blocked = prod_client.get("/v1/meta", headers={"X-Forwarded-For": "10.0.0.1"})
        other = prod_client.get("/v1/meta", headers={"X-Forwarded-For": "10.0.0.2"})
        assert blocked.status_code == 429
        assert other.status_code == 200

    def test_keyed_by_the_address_railway_names(self, prod_client: TestClient) -> None:
        # A visitor cannot dodge the limit by sending a forwarded address.
        answers = [
            prod_client.get(
                "/v1/meta", headers={"X-Real-IP": "10.0.0.3", "X-Forwarded-For": f"10.1.0.{turn}"}
            ).status_code
            for turn in range(4)
        ]
        other = prod_client.get("/v1/meta", headers={"X-Real-IP": "10.0.0.4"})
        assert answers == [200, 200, 200, 429]
        assert other.status_code == 200

    def test_health_is_never_limited(self, prod_client: TestClient) -> None:
        for _ in range(10):
            assert prod_client.get("/health").status_code == 200

    def test_dev_mode_is_unlimited(self, client: TestClient) -> None:
        for _ in range(10):
            assert client.get("/v1/meta").status_code == 200


class TestTokenBucket:
    def test_refills_over_time(self) -> None:
        bucket = TokenBucket(per_minute=60)  # one per second
        assert bucket.check("ip", now=0.0) == 0.0
        for _ in range(59):
            bucket.check("ip", now=0.0)
        wait = bucket.check("ip", now=0.0)
        assert wait == pytest.approx(1.0)
        assert bucket.check("ip", now=2.0) == 0.0  # refilled

    def test_sweep_drops_stale_buckets(self) -> None:
        bucket = TokenBucket(per_minute=60)
        for i in range(5000):
            bucket.check(f"ip-{i}", now=0.0)
        bucket.sweep(now=500.0)
        assert len(bucket._buckets) == 0


def test_access_log_line(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger="flourish_api.access"):
        client.get("/v1/meta")
    line = next(r.message for r in caplog.records if "/v1/meta" in r.message)
    assert "200" in line and "ms" in line


def test_sentry_only_with_dsn(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert init_sentry(Settings(data_path=tmp_path / "no.duckdb")) is False

    calls: list[dict] = []
    import sentry_sdk

    monkeypatch.setattr(sentry_sdk, "init", lambda **kwargs: calls.append(kwargs))
    settings = Settings(
        data_path=tmp_path / "no.duckdb",
        sentry_dsn="https://examplekey@o0.ingest.sentry.io/0",
    )
    assert init_sentry(settings) is True
    assert calls and calls[0]["dsn"] == settings.sentry_dsn
    assert calls[0]["environment"] == "dev"
