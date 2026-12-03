"""Queue ordering and fallback semantics."""

from __future__ import annotations

import pytest

from app.scheduler.queue import JobQueue, MemoryQueue


@pytest.mark.asyncio
async def test_fifo_orders_by_arrival():
    queue = MemoryQueue("fifo")
    await queue.enqueue("later", priority=10, queued_at=200.0)
    await queue.enqueue("earlier", priority=1, queued_at=100.0)

    assert await queue.ordered_ids() == ["earlier", "later"]


@pytest.mark.asyncio
async def test_priority_orders_high_first():
    queue = MemoryQueue("priority")
    await queue.enqueue("low", priority=1, queued_at=100.0)
    await queue.enqueue("high", priority=9, queued_at=200.0)
    await queue.enqueue("mid", priority=5, queued_at=150.0)

    assert await queue.ordered_ids() == ["high", "mid", "low"]


@pytest.mark.asyncio
async def test_priority_tie_breaks_by_arrival():
    queue = MemoryQueue("priority")
    await queue.enqueue("second", priority=5, queued_at=200.0)
    await queue.enqueue("first", priority=5, queued_at=100.0)

    assert await queue.ordered_ids() == ["first", "second"]


@pytest.mark.asyncio
async def test_remove_and_size():
    queue = MemoryQueue("fair")
    await queue.enqueue("a", 5, 1.0)
    await queue.enqueue("b", 5, 2.0)
    assert await queue.size() == 2

    await queue.remove("a")
    assert await queue.size() == 1
    assert await queue.ordered_ids() == ["b"]

    await queue.remove("missing")
    assert await queue.size() == 1


@pytest.mark.asyncio
async def test_reconcile_replaces_contents():
    queue = MemoryQueue("fifo")
    await queue.enqueue("stale", 1, 1.0)
    await queue.reconcile([("a", 5, 10.0), ("b", 5, 20.0)])

    assert await queue.ordered_ids() == ["a", "b"]


@pytest.mark.asyncio
async def test_facade_falls_back_to_memory_when_redis_unreachable(tmp_path):
    from tests.conftest import build_settings

    settings = build_settings(tmp_path, redis_url="redis://127.0.0.1:1/0")
    queue = JobQueue(settings)
    backend = await queue.connect()
    assert backend == "memory"

    await queue.enqueue("job-1", 5, 1.0)
    assert await queue.ordered_ids() == ["job-1"]
    assert await queue.size() == 1
    await queue.close()
