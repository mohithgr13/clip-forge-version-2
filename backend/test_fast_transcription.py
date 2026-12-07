import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

from app.services.transcription import groq_service
from app.services.transcription.transcript_reuse import audio_fingerprint, find_complete_transcript


class TranscriptReuseTests(unittest.TestCase):
    def test_same_owner_requires_exact_audio_and_full_transcript(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "new.wav"
            source.write_bytes(b"exact test audio")
            project = {"id": "new", "user_id": "owner", "source_type": "youtube", "youtube_id": "id"}
            transcript = {
                "language": "en", "complete_for_analysis": True,
                "segments": [{"text": "Complete transcript."}], "candidate_moments": [{"title": "skip"}],
            }
            old = {**project, "id": "old", "transcript": transcript}
            old_folder = root / "old"
            old_folder.mkdir()
            old_audio = old_folder / "audio.wav"
            old_audio.write_bytes(source.read_bytes())
            fingerprint = audio_fingerprint(str(source))

            def search(candidate):
                return find_complete_transcript(
                    project, [candidate], str(source), fingerprint, "en", root,
                    lambda value, language: value["language"] == language,
                )

            self.assertIsNone(search({**old, "user_id": "somebody-else"}))
            self.assertIsNone(search({**old, "transcript": {**transcript, "complete_for_analysis": False}}))
            result = search(old)
            self.assertIsNotNone(result)
            self.assertEqual(result["audio_fingerprint"], fingerprint)
            self.assertNotIn("candidate_moments", result)
            result["segments"][0]["text"] = "Changed independently."
            self.assertEqual(transcript["segments"][0]["text"], "Complete transcript.")
            old_audio.write_bytes(b"other test audio")
            self.assertIsNone(search(old))


class GroqTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.payload = {
            "duration": 5.0,
            "language": "English",
            "text": "Hello there.",
            "segments": [{"start": 1.0, "end": 2.0, "text": "Hello there."}],
            "words": [{"start": 1.0, "end": 1.5, "word": "Hello"},
                      {"start": 1.5, "end": 2.0, "word": "there"}],
        }

    async def test_requests_real_word_and_segment_timestamps(self):
        def respond(request):
            self.assertEqual(request.url.host, "api.groq.com")
            multipart = request.content
            self.assertIn(b'name="timestamp_granularities[]"', multipart)
            self.assertIn(b'\r\nword\r\n', multipart)
            self.assertIn(b'\r\nsegment\r\n', multipart)
            return httpx.Response(200, json=self.payload)
        with patch.object(groq_service, "_read_chunk", return_value=b"fixture wav"):
            async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
                language, segments = await groq_service._request_chunk(client, "fixture.wav", 16000, 80000)
        self.assertEqual(language, "en")
        self.assertEqual(segments[0]["words"][1]["end"], 3.0)
        self.assertEqual(segments[0]["text"], "Hello there.")

    async def test_retries_only_the_rate_limited_chunk(self):
        responses = [
            httpx.Response(429, headers={"Retry-After": "3"}),
            httpx.Response(200, json=self.payload),
        ]
        with patch.object(groq_service, "_read_chunk", return_value=b"fixture wav"), patch.object(
            groq_service.asyncio, "sleep", new_callable=AsyncMock
        ) as sleep:
            transport = httpx.MockTransport(lambda _: responses.pop(0))
            async with httpx.AsyncClient(transport=transport) as client:
                language, _ = await groq_service._request_chunk(client, "fixture.wav", 0, 80000)
        self.assertEqual(language, "en")
        self.assertEqual(responses, [])
        sleep.assert_awaited_once_with(3.0)

    def test_rejects_missing_timestamps_or_incomplete_chunk(self):
        with self.assertRaises(groq_service.CloudTranscriptionUnavailable):
            groq_service._parse_chunk({**self.payload, "words": []}, 0, 80000)
        with self.assertRaises(groq_service.CloudTranscriptionUnavailable):
            groq_service._parse_chunk({**self.payload, "duration": 2.0}, 0, 80000)

    async def test_covers_three_hours_before_returning(self):
        class Reader:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def getframerate(self): return 16000
            def getnchannels(self): return 1
            def getsampwidth(self): return 2
            def getnframes(self): return 3 * 3600 * 16000

        later_request_started = asyncio.Event()

        async def respond(_, path, start, count):
            if start == 0:
                await asyncio.wait_for(later_request_started.wait(), timeout=3)
            if start >= 2 * groq_service._CHUNK_SECONDS * 16000 - 2 * 16000:
                later_request_started.set()
            self.assertLess(count * 2, 25 * 1000 * 1000)
            language, segments = groq_service._parse_chunk(
                {**self.payload, "duration": count / 16000}, start, count
            )
            return language, segments

        request = AsyncMock(side_effect=respond)
        progress = []
        with patch.object(groq_service.wave, "open", return_value=Reader()), patch.object(
            groq_service, "_request_chunk", request,
        ), patch.object(groq_service.settings, "GROQ_TRANSCRIPTION_CONCURRENCY", 2):
            result = await groq_service.transcribe_with_groq(
                "unused", "en", lambda fraction, *_: progress.append(fraction)
            )
        windows = sorted((call.args[2], call.args[3]) for call in request.await_args_list)
        self.assertEqual(progress, sorted(progress))
        self.assertEqual(progress[-1], 1.0)
        self.assertEqual(result["segments"][0]["start"], 1.0)
        self.assertEqual(windows[0][0], 0)
        self.assertEqual(sum(windows[-1]), 3 * 3600 * 16000)
        self.assertTrue(all(a + n >= b for (a, n), (b, _) in zip(windows, windows[1:])))
        self.assertEqual(len(result["segments"]), len(windows))
        self.assertEqual(result["segments"][0]["text"], "Hello there.")

