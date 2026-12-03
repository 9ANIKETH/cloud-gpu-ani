"""In-process sliding-window rate limiter.

Single-process only by design for the MVP. For multi-replica deployments the
same interface can be backed by Redis. Limits are enforced before route
handling so expensive endpoints are protected.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import Settings

AUTH_PREFIXES = ("/api/auth/login", "/api/auth/register")


@dataclass
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    reset_seconds: int


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._last_cleanup = time.monotonic()

    def check(self, key: str, limit: int, window_seconds: int = 60) -> RateLimitResult:
        now = time.monotonic()
        with self._lock:
            bucket = self._events[key]
            cutoff = now - window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                reset = max(1, int(bucket[0] + window_seconds - now))
                return RateLimitResult(False, limit, 0, reset)
            bucket.append(now)
            self._cleanup(now)
            return RateLimitResult(True, limit, max(0, limit - len(bucket)), window_seconds)

    def _cleanup(self, now: float) -> None:
        if now - self._last_cleanup < 300:
            return
        self._last_cleanup = now
        cutoff = now - 120
        stale = [key for key, bucket in self._events.items() if not bucket or bucket[-1] <= cutoff]
        for key in stale:
            self._events.pop(key, None)


limiter = SlidingWindowLimiter()


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, settings: Settings) -> None:  # noqa: ANN001
        super().__init__(app)
        self.settings = settings

    async def dispatch(self, request: Request, call_next):  # noqa: ANN001, ANN201
        if request.method == "OPTIONS" or request.url.path in {"/health", "/api/health"}:
            return await call_next(request)

        client_ip = request.client.host if request.client else "unknown"
        is_auth = any(request.url.path.startswith(p) for p in AUTH_PREFIXES)
        limit = (
            self.settings.auth_rate_limit_per_minute
            if is_auth
            else self.settings.rate_limit_per_minute
        )
        key = f"{client_ip}:{'auth' if is_auth else 'api'}"
        result = limiter.check(key, limit)

        if not result.allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "detail": "Rate limit exceeded. Slow down and retry shortly.",
                    "retry_after": result.reset_seconds,
                },
                headers={
                    "Retry-After": str(result.reset_seconds),
                    "X-RateLimit-Limit": str(result.limit),
                    "X-RateLimit-Remaining": "0",
                },
            )

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(result.limit)
        response.headers["X-RateLimit-Remaining"] = str(result.remaining)
        return response
