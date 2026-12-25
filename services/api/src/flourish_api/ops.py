"""Operational middleware: ETag/Cache-Control, in-process LRU, rate limit,
gzip, logs.

The data is immutable per deployment, so every /v1 GET response is a pure
function of (build, data_version, canonical query). That gives two cheap
wins (ADR-0008): the **ETag is computed from the request alone** — a matching
``If-None-Match`` returns 304 before any work happens — and a small
**in-process LRU** keyed the same way serves repeat queries without
touching DuckDB. Requests that do need work take turns (ADR-0036): the
host is one processor and 512 MB, where ten at once finish no sooner and
together need more memory than there is. Rate limiting is a per-IP token bucket, per instance
(acceptable at Cloud Run max-2 instances, and documented as such).
Responses of 1 kB or more are gzipped for clients that accept it
(ADR-0033); the ETag names the uncompressed body, so it is sent weak.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp

from flourish_api.config import Settings

logger = logging.getLogger("flourish_api.access")

# "no-cache" means "reuse only after revalidating": the request URLs carry
# no data_version, so a fixed max-age let browsers replay a previous
# release's envelope shape for a day after a deploy. Revalidation is an
# If-None-Match round trip that returns 304 before any work happens
# (ADR-0008, revised 24 Sept).
CACHE_CONTROL = "public, no-cache"

#: Responses this size or larger are gzipped (Starlette's GZipMiddleware,
#: which then adds ``Vary: Accept-Encoding`` itself); smaller ones go as
#: they are, and the cache middleware adds the Vary.
GZIP_MINIMUM_SIZE = 1024


def canonical_key(request: Request, data_version: str | None, build: str = "dev") -> str:
    """The cache key and ETag source. ``build`` is the deployed commit, so a
    release that changes a response's shape without a new data build never
    lets a browser revalidate a body from the release before (ADR-0019)."""
    query = "&".join(sorted(f"{k}={v}" for k, v in request.query_params.multi_items()))
    return f"{build}:{data_version or 'absent'}:{request.url.path}?{query}"


def opaque_tag(key: str) -> str:
    return '"' + hashlib.sha256(key.encode()).hexdigest()[:20] + '"'


def etag_for(key: str) -> str:
    """Weak (``W/``): the tag names the uncompressed body, and one tag
    covers it gzipped or not, so a gzipped client's 304 still matches."""
    return "W/" + opaque_tag(key)


@dataclass
class CachedResponse:
    body: bytes
    media_type: str
    headers: dict[str, str]


class ResponseCache:
    """A size-bounded LRU of successful /v1 response bodies."""

    def __init__(self, max_entries: int) -> None:
        self.max_entries = max_entries
        self._entries: OrderedDict[str, CachedResponse] = OrderedDict()
        self.hits = 0
        self.misses = 0

    def get(self, key: str) -> CachedResponse | None:
        entry = self._entries.get(key)
        if entry is None:
            self.misses += 1
            return None
        self._entries.move_to_end(key)
        self.hits += 1
        return entry

    def put(self, key: str, entry: CachedResponse) -> None:
        if self.max_entries <= 0:
            return
        self._entries[key] = entry
        self._entries.move_to_end(key)
        while len(self._entries) > self.max_entries:
            self._entries.popitem(last=False)


VARY = {"Vary": "Accept-Encoding"}


def vary_for(body: bytes) -> dict[str, str]:
    """The Vary header a body below the gzip threshold needs; a larger one
    gets it from GZipMiddleware, which would otherwise repeat it."""
    return VARY if len(body) < GZIP_MINIMUM_SIZE else {}


class CacheMiddleware(BaseHTTPMiddleware):
    """ETag + Cache-Control + LRU for GET /v1/*, and the line in front of
    the work: ``at_once`` requests are computed at a time."""

    def __init__(
        self, app: ASGIApp, cache: ResponseCache, build: str = "dev", at_once: int = 1
    ) -> None:
        super().__init__(app)
        self.cache = cache
        self.build = build
        self.turn = asyncio.Semaphore(at_once)

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.method != "GET" or not request.url.path.startswith("/v1"):
            return await call_next(request)
        store = request.app.state.store
        key = canonical_key(request, store.data_version, self.build)
        etag = etag_for(key)
        # Weak comparison (RFC 9110 §13.1.2): a client or proxy may send the
        # tag back with or without its W/ prefix.
        if opaque_tag(key) in request.headers.get("if-none-match", ""):
            return Response(
                status_code=304,
                headers={"ETag": etag, "Cache-Control": CACHE_CONTROL, **VARY},
            )

        cached = self.cache.get(key)
        if cached is None:
            async with self.turn:
                # Someone ahead in the line may have asked the same thing.
                cached = self.cache.get(key)
                if cached is None:
                    return await self.compute(request, call_next, key, etag)
        headers = {
            **cached.headers,
            **vary_for(cached.body),
            "ETag": etag,
            "Cache-Control": CACHE_CONTROL,
            "X-Cache": "hit",
        }
        return Response(content=cached.body, media_type=cached.media_type, headers=headers)

    async def compute(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
        key: str,
        etag: str,
    ) -> Response:
        response = await call_next(request)
        if response.status_code != 200:
            return response
        body = b"".join([chunk async for chunk in response.body_iterator])  # type: ignore[attr-defined]
        media_type = response.headers.get("content-type", "application/json")
        passthrough = {
            k: v for k, v in response.headers.items() if k.lower() in ("content-disposition",)
        }
        self.cache.put(key, CachedResponse(body=body, media_type=media_type, headers=passthrough))
        headers = {
            **passthrough,
            **vary_for(body),
            "ETag": etag,
            "Cache-Control": CACHE_CONTROL,
            "X-Cache": "miss",
        }
        return Response(content=body, status_code=200, media_type=media_type, headers=headers)


class TokenBucket:
    def __init__(self, per_minute: int) -> None:
        self.capacity = float(per_minute)
        self.rate = per_minute / 60.0
        self._buckets: dict[str, tuple[float, float]] = {}  # key -> (tokens, stamp)

    def check(self, key: str, now: float | None = None) -> float:
        """0.0 when allowed (consumes a token) else seconds to wait."""
        now = time.monotonic() if now is None else now
        tokens, stamp = self._buckets.get(key, (self.capacity, now))
        tokens = min(self.capacity, tokens + (now - stamp) * self.rate)
        if tokens >= 1.0:
            self._buckets[key] = (tokens - 1.0, now)
            return 0.0
        self._buckets[key] = (tokens, now)
        return (1.0 - tokens) / self.rate

    def sweep(self, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        if len(self._buckets) <= 4096:
            return
        self._buckets = {
            key: (tokens, stamp)
            for key, (tokens, stamp) in self._buckets.items()
            if now - stamp < 120.0
        }


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Per-IP token bucket on /v1 (prod only; per instance, ADR-0008)."""

    def __init__(self, app: ASGIApp, per_minute: int) -> None:
        super().__init__(app)
        self.bucket = TokenBucket(per_minute)

    @staticmethod
    def client_key(request: Request) -> str:
        # Railway names the visitor in X-Real-IP (ADR-0036), Cloud Run in
        # X-Forwarded-For; without either every visitor is the proxy.
        real = request.headers.get("x-real-ip")
        if real:
            return real.strip()
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return request.client.host if request.client else "unknown"

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if not request.url.path.startswith("/v1"):
            return await call_next(request)
        wait = self.bucket.check(self.client_key(request))
        self.bucket.sweep()
        if wait > 0:
            return Response(
                content=json.dumps({"detail": "rate limit exceeded"}),
                status_code=429,
                media_type="application/json",
                headers={"Retry-After": str(math.ceil(wait))},
            )
        return await call_next(request)


class AccessLogMiddleware(BaseHTTPMiddleware):
    """One structured line per request (JSON in prod, terse in dev)."""

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        super().__init__(app)
        self.as_json = settings.env == "prod"

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        record = {
            "method": request.method,
            "path": request.url.path,
            "query": str(request.url.query),
            "status": response.status_code,
            "ms": round(elapsed_ms, 1),
            "cache": response.headers.get("x-cache"),
        }
        if self.as_json:
            logger.info(json.dumps(record, separators=(",", ":")))
        else:
            logger.info(
                "%s %s%s -> %s in %.1f ms%s",
                record["method"],
                record["path"],
                f"?{record['query']}" if record["query"] else "",
                record["status"],
                record["ms"],
                f" [{record['cache']}]" if record["cache"] else "",
            )
        return response


class JsonErrorMiddleware(BaseHTTPMiddleware):
    """An unhandled exception becomes a JSON 500 *here*, inside the CORS
    middleware, so a browser sees the error (Starlette's default handler
    runs outside CORS and its bare 500 carries no CORS headers — the
    front end then reports a network failure and calls the service
    offline). The body names the failure; nothing is swallowed."""

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        try:
            return await call_next(request)
        except Exception as exc:  # the point is to report every kind
            logger.exception("unhandled error on %s", request.url.path)
            return JSONResponse(
                status_code=500,
                content={"detail": f"Internal server error: {type(exc).__name__}: {exc}"},
            )


def install_middleware(app: FastAPI, settings: Settings) -> None:
    """Order (outermost first): access log → gzip → rate limit → cache/ETag
    → JSON errors (innermost, so the others see a real response). Gzip sits
    outside the cache, so the LRU holds plain bodies and one entry serves
    clients that do and don't accept gzip."""
    app.add_middleware(JsonErrorMiddleware)
    # The deployed commit (FA_GIT_SHA) keys every ETag; without one (local
    # dev), each process start does, so a restart never replays old shapes.
    build = settings.git_sha or f"dev-{int(time.time())}"
    app.add_middleware(
        CacheMiddleware,
        cache=ResponseCache(settings.cache_size),
        build=build,
        at_once=settings.requests_at_once,
    )
    if settings.env == "prod" and settings.rate_limit_per_minute > 0:
        app.add_middleware(RateLimitMiddleware, per_minute=settings.rate_limit_per_minute)
    app.add_middleware(GZipMiddleware, minimum_size=GZIP_MINIMUM_SIZE)
    app.add_middleware(AccessLogMiddleware, settings=settings)


def init_sentry(settings: Settings) -> bool:
    """Initialise Sentry only when a DSN is configured (docs/SETUP.md)."""
    if not settings.sentry_dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(dsn=settings.sentry_dsn, environment=settings.env, traces_sample_rate=0.0)
    return True
