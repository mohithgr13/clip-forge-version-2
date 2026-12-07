import asyncio
import unittest
from unittest.mock import Mock, patch

from app.tasks.queue_manager import SmartJobQueue


class QueueStartupTests(unittest.IsolatedAsyncioTestCase):
    async def test_concurrent_first_submissions_share_one_worker_pool(self):
        queue = SmartJobQueue()
        completed = []
        recover = Mock()

        async def handler(run):
            completed.append(run["project_id"])

        queue.register_handler("vod", handler)
        with (
            patch("app.tasks.queue_manager.mark_stale_queue_jobs_interrupted", recover),
            patch("app.tasks.queue_manager.upsert_queue_job"),
            patch("app.tasks.queue_manager._is_redis_reachable", return_value=False),
            patch("app.tasks.queue_manager.get_ram_usage", return_value={"ram_percent": 20}),
            patch("app.tasks.queue_manager.settings.QUEUE_MAX_CONCURRENT_JOBS", 1),
        ):
            try:
                await asyncio.gather(queue.enqueue("first", "vod"), queue.enqueue("second", "vod"))
                await asyncio.wait_for(queue._queue.join(), timeout=5)
                self.assertCountEqual(completed, ["first", "second"])
                self.assertEqual(len(queue._workers), 1)
                recover.assert_called_once()
            finally:
                for worker in queue._workers:
                    worker.cancel()
                await asyncio.gather(*queue._workers, return_exceptions=True)
