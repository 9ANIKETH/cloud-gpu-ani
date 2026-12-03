"""Queue backends for pending jobs.

Redis is the authoritative ordering index; the database remains the source of
truth for lifecycle state. If Redis is unavailable the scheduler uses an
equivalent in-process index and logs a warning, so a Redis outage degrades
performance rather than dropping jobs.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Iterable
from typing import Protocol

from app.core.config import Settings

logger = logging.getLogger(__name__)

QUEUE_KEY = "lgc:queue:jobs"


class QueueBackend(Protocol):
    name: str

    async def connect(self) -> bool: ...
    async def enqueue(self, job_id: str, priority: int, queued_at: float) -> None: ...
    async def remove(self, job_id: str) -> None: ...
    async def ordered_ids(self, limit: int = 200) -> list[str]: ...
    async def size(self) -> int: ...
    async def reconcile(self, jobs: Iterable[tuple[str, int, float]]) -> None: ...
    async def close(self) -> None: ...


class MemoryQueue:
    name = "memory"

    def __init__(self, strategy: str = "fair") -> None:
        self.strategy = strategy
        self._items: dict[str, tuple[float, float]] = {}

    def _score(self, priority: int, queued_at: float) -> float:
        if self.strategy == "fifo":
            return queued_at
        return (11 - max(1, min(10, priority))) * 10_000_000_000 + queued_at

    async def connect(self) -> bool:
        return True

    async def enqueue(self, job_id: str, priority: int, queued_at: float) -> None:
        self._items[job_id] = (self._score(priority, queued_at), queued_at)

    async def remove(self, job_id: str) -> None:
        self._items.pop(job_id, None)

    async def ordered_ids(self, limit: int = 200) -> list[str]:
        ordered = sorted(self._items.items(), key=lambda kv: kv[1][0])
        return [job_id for job_id, _ in ordered[:limit]]

    async def size(self) -> int:
        return len(self._items)

    async def reconcile(self, jobs: Iterable[tuple[str, int, float]]) -> None:
        self._items.clear()
        for job_id, priority, queued_at in jobs:
            await self.enqueue(job_id, priority, queued_at)

    async def close(self) -> None:
        self._items.clear()


class RedisQueue:
    name = "redis"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.strategy = settings.queue_strategy
        self._redis = None

    def _score(self, priority: int, queued_at: float) -> float:
        if self.strategy == "fifo":
            return queued_at
        return (11 - max(1, min(10, priority))) * 10_000_000_000 + queued_at

    async def connect(self) -> bool:
        try:
            import redis.asyncio as aioredis

            self._redis = aioredis.from_url(
                self.settings.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2,
            )
            await self._redis.ping()
            logger.info("Connected to Redis queue at %s", self.settings.redis_url)
            return True
        except Exception as exc:  # noqa: BLE001 - degrade to memory
            logger.warning("Redis unavailable (%s); using in-process queue", exc)
            self._redis = None
            return False

    async def enqueue(self, job_id: str, priority: int, queued_at: float) -> None:
        if self._redis is None:
            return
        try:
            await self._redis.zadd(QUEUE_KEY, {job_id: self._score(priority, queued_at)})
        except Exception as exc:  # noqa: BLE001
            logger.warning("Redis enqueue failed: %s", exc)

    async def remove(self, job_id: str) -> None:
        if self._redis is None:
            return
        try:
            await self._redis.zrem(QUEUE_KEY, job_id)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Redis remove failed: %s", exc)

    async def ordered_ids(self, limit: int = 200) -> list[str]:
        if self._redis is None:
            return []
        try:
            return list(await self._redis.zrange(QUEUE_KEY, 0, limit - 1))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Redis range failed: %s", exc)
            return []

    async def size(self) -> int:
        if self._redis is None:
            return 0
        try:
            return int(await self._redis.zcard(QUEUE_KEY))
        except Exception:  # noqa: BLE001
            return 0

    async def reconcile(self, jobs: Iterable[tuple[str, int, float]]) -> None:
        if self._redis is None:
            return
        try:
            async with self._redis.pipeline(transaction=True) as pipe:
                pipe.delete(QUEUE_KEY)
                mapping = {
                    job_id: self._score(priority, queued_at)
                    for job_id, priority, queued_at in jobs
                }
                if mapping:
                    pipe.zadd(QUEUE_KEY, mapping)
                await pipe.execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Redis reconcile failed: %s", exc)

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None


class JobQueue:
    """Facade that selects Redis when reachable and falls back to memory."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.redis = RedisQueue(settings)
        self.memory = MemoryQueue(settings.queue_strategy)
        self._use_redis = False

    @property
    def backend(self) -> str:
        return "redis" if self._use_redis else "memory"

    async def connect(self) -> str:
        self._use_redis = await self.redis.connect()
        return self.backend

    async def _call(self, name: str, *args, **kwargs):  # noqa: ANN002, ANN003, ANN202
        if self._use_redis:
            try:
                return await getattr(self.redis, name)(*args, **kwargs)
            except Exception as exc:  # noqa: BLE001
                logger.error("Redis queue failed (%s); switching to memory", exc)
                self._use_redis = False
        return await getattr(self.memory, name)(*args, **kwargs)

    async def enqueue(self, job_id: str, priority: int, queued_at: float) -> None:
        await self._call("enqueue", job_id, priority, queued_at)

    async def remove(self, job_id: str) -> None:
        await self._call("remove", job_id)

    async def ordered_ids(self, limit: int = 200) -> list[str]:
        return await self._call("ordered_ids", limit)

    async def size(self) -> int:
        return await self._call("size")

    async def reconcile(self, jobs: Iterable[tuple[str, int, float]]) -> None:
        items = list(jobs)
        await self.memory.reconcile(items)
        if self._use_redis:
            await self.redis.reconcile(items)

    async def close(self) -> None:
        await self.redis.close()
        await self.memory.close()

    @staticmethod
    def now() -> float:
        return time.time()
