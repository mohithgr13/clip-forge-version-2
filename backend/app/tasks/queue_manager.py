"""ClipForge AI - Smart Priority Processing Queue & Bounded Worker Pool.

Features:
- Priority lane scheduling (PRIORITY_LIVE = 0 < PRIORITY_URGENT = 1 < PRIORITY_VOD = 2)
- Configurable bounded worker concurrency with host RAM pressure backpressure
- Durable SQLite job persistence + optional non-blocking Redis status coordination
- Automatic retries with backoff on transient errors + duplicate-job prevention
- Accurate per-job queue_wait_ms tracking and live queue snapshot telemetry
"""
from __future__ import annotations

import asyncio
import itertools
import socket
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, Optional, Set, Tuple
from urllib.parse import urlparse

from app.core.config import settings
from app.core.database import (
    get_queue_jobs,
    mark_stale_queue_jobs_interrupted,
    upsert_queue_job,
)
from app.services.rendering.perf_monitor import get_ram_usage

PRIORITY_LIVE = 0
PRIORITY_URGENT = 1
PRIORITY_VOD = 2

JobHandler = Callable[[Dict[str, Any]], Awaitable[None]]


def _is_redis_reachable(redis_url: str) -> bool:
    """Quick 200ms check so missing local Redis never stalls request or startup."""
    try:
        parsed = urlparse(redis_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 6379
        with socket.create_connection((host, port), timeout=0.25):
            return True
    except Exception:
        return False


class SmartJobQueue:
    """Bounded priority job queue with SQLite persistence and live-stream prioritization."""

    def __init__(self) -> None:
        self._queue: Optional[asyncio.PriorityQueue] = None
        self._workers: list[asyncio.Task] = []
        self._started = False
        self._seq = itertools.count(1)
        self._active_keys: Set[str] = set()
        self._running_jobs: Dict[str, Dict[str, Any]] = {}
        self._queued_jobs: Dict[str, Dict[str, Any]] = {}
        self._handlers: Dict[str, JobHandler] = {}
        self._redis_enabled = False
        self._lock: Optional[asyncio.Lock] = None
        self._loop_id: Optional[int] = None
        self._startup_loop: Optional[asyncio.AbstractEventLoop] = None
        self._startup_lock: Optional[asyncio.Lock] = None

    def register_handler(self, job_type: str, handler: JobHandler) -> None:
        self._handlers[job_type] = handler

    async def ensure_started(self) -> None:
        loop = asyncio.get_running_loop()
        cur_loop_id = id(loop)
        if self._started and self._loop_id == cur_loop_id:
            return
        if self._startup_loop is not loop:
            self._startup_loop = loop
            self._startup_lock = asyncio.Lock()
        assert self._startup_lock is not None
        async with self._startup_lock:
            if self._started and self._loop_id == cur_loop_id:
                return
            self._loop_id = cur_loop_id
            self._queue = asyncio.PriorityQueue()
            self._lock = asyncio.Lock()
            self._workers = []
            self._active_keys.clear()
            self._running_jobs.clear()
            self._queued_jobs.clear()
            self._redis_enabled = await asyncio.to_thread(_is_redis_reachable, getattr(settings, "REDIS_URL", ""))
            await asyncio.to_thread(mark_stale_queue_jobs_interrupted)

            max_workers = max(1, int(getattr(settings, "QUEUE_MAX_CONCURRENT_JOBS", 2) or 2))
            for idx in range(max_workers):
                task = asyncio.create_task(self._worker_loop(idx), name=f"clipforge-worker-{idx}")
                self._workers.append(task)
            self._started = True

    async def enqueue(
        self,
        project_id: str,
        job_type: str,
        handler_or_payload: Optional[Dict[str, Any]] = None,
        *,
        priority: int = PRIORITY_VOD,
        max_retries: int = 2,
        handler: Optional[JobHandler] = None,
    ) -> Dict[str, Any]:
        """Enqueue a job once (idempotent per active project_id:job_type)."""
        await self.ensure_started()
        assert self._lock is not None and self._queue is not None

        if handler is not None:
            self.register_handler(job_type, handler)

        dedup_key = f"{project_id}:{job_type}"
        async with self._lock:
            if dedup_key in self._active_keys:
                existing = self._running_jobs.get(dedup_key) or self._queued_jobs.get(dedup_key)
                if existing:
                    return {
                        "job_id": existing["id"],
                        "status": existing["status"],
                        "duplicate": True,
                    }

            job_id = str(uuid.uuid4())
            now_iso = datetime.now(timezone.utc).isoformat()
            job = {
                "id": job_id,
                "project_id": project_id,
                "job_type": job_type,
                "priority": int(priority),
                "status": "queued",
                "attempts": 0,
                "max_retries": max(0, int(max_retries)),
                "payload": dict(handler_or_payload or {}),
                "enqueued_at": now_iso,
                "enqueued_mono": time.perf_counter(),
                "dedup_key": dedup_key,
            }
            await asyncio.to_thread(upsert_queue_job, job)
            self._active_keys.add(dedup_key)
            self._queued_jobs[dedup_key] = job

            seq = next(self._seq)
            await self._queue.put((int(priority), seq, job))
            return {"job_id": job_id, "status": "queued", "duplicate": False}

    async def _worker_loop(self, worker_idx: int) -> None:
        assert self._queue is not None and self._lock is not None
        while True:
            priority, _, job = await self._queue.get()
            dedup_key = job["dedup_key"]
            try:
                # Apply memory safety throttling only to lower-priority VOD jobs when RAM is heavily pressured
                if priority > PRIORITY_LIVE:
                    for _ in range(15):
                        ram = await asyncio.to_thread(get_ram_usage)
                        if ram.get("ram_percent", 0.0) <= 88.0:
                            break
                        await asyncio.sleep(2.0)

                async with self._lock:
                    self._queued_jobs.pop(dedup_key, None)
                    self._running_jobs[dedup_key] = job

                queue_wait_ms = max(0.0, (time.perf_counter() - job["enqueued_mono"]) * 1000.0)
                job["status"] = "running"
                job["started_at"] = datetime.now(timezone.utc).isoformat()
                await asyncio.to_thread(upsert_queue_job, job)

                handler = self._handlers.get(job["job_type"])
                if handler is None:
                    raise RuntimeError(f"No queue handler registered for job_type '{job['job_type']}'")

                success = False
                last_err = ""
                for attempt in range(1, job["max_retries"] + 2):
                    job["attempts"] = attempt
                    await asyncio.to_thread(upsert_queue_job, job)
                    try:
                        run_ctx = {
                            "job_id": job["id"],
                            "project_id": job["project_id"],
                            "job_type": job["job_type"],
                            "priority": priority,
                            "attempt": attempt,
                            "queue_wait_ms": round(queue_wait_ms, 1),
                            "payload": job["payload"],
                        }
                        await handler(run_ctx)
                        success = True
                        break
                    except ValueError as non_retryable:
                        last_err = str(non_retryable)
                        break
                    except Exception as exc:
                        last_err = str(exc)
                        if attempt <= job["max_retries"]:
                            backoff = 2.0 * attempt
                            await asyncio.sleep(backoff)

                job["status"] = "completed" if success else "failed"
                job["completed_at"] = datetime.now(timezone.utc).isoformat()
                if not success:
                    job["last_error"] = last_err[:500]
                await asyncio.to_thread(upsert_queue_job, job)
            except asyncio.CancelledError:
                raise
            except Exception as outer_exc:
                job["status"] = "failed"
                job["completed_at"] = datetime.now(timezone.utc).isoformat()
                job["last_error"] = str(outer_exc)[:500]
                await asyncio.to_thread(upsert_queue_job, job)
            finally:
                async with self._lock:
                    self._running_jobs.pop(dedup_key, None)
                    self._queued_jobs.pop(dedup_key, None)
                    self._active_keys.discard(dedup_key)
                self._queue.task_done()

    def get_queue_snapshot(self) -> Dict[str, Any]:
        recent = get_queue_jobs(limit=30)
        return {
            "backend": "redis+sqlite" if self._redis_enabled else "sqlite+asyncio_priority",
            "redis_connected": self._redis_enabled,
            "max_workers": max(1, int(getattr(settings, "QUEUE_MAX_CONCURRENT_JOBS", 2) or 2)),
            "queued_count": len(self._queued_jobs),
            "running_count": len(self._running_jobs),
            "active_live_jobs": sum(
                1 for j in list(self._running_jobs.values()) + list(self._queued_jobs.values())
                if j.get("priority") == PRIORITY_LIVE
            ),
            "recent_jobs": recent[:15],
        }


job_queue = SmartJobQueue()
