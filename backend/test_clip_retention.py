import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from app.services.analysis import interest_detector
from app.services.analysis.media_context import identify_speakers
from app.services.analysis.retention import (
    WEIGHTS, add_measured_media_quality, apply_retention_rubric,
)
from app.services.clipping.quality_checker import (
    validate_and_repair_candidates, verify_rendered_clip,
)


class RetentionTests(unittest.TestCase):
    def test_weights_and_grounded_hook(self):
        candidate = {
            "start_time": 1.0, "end_time": 21.0,
            "transcript_excerpt": "The fan stopped when I closed the cover.",
            "hook_quote": "The fan stopped when I closed the cover.",
            "hook_suggestion": "A fire burned the entire building down.",
            "editorial_ratings": {
                "audience_interest": 10, "context": 10, "entertainment": 10,
                "phases": {"first_3_seconds": 10, "first_5_seconds": 10, "middle": 10, "ending": 10},
            },
        }
        apply_retention_rubric(candidate, scene_cuts=[5.0])
        self.assertEqual(sum(WEIGHTS.values()), 100)
        self.assertEqual(candidate["engagement_score"], 95)
        self.assertEqual(candidate["editorial"]["hook_quote"], candidate["transcript_excerpt"])
        self.assertEqual(candidate["editorial"]["hook_suggestion"], "")
        self.assertEqual(candidate["editorial"]["scene_changes"], 1)
        candidate["quality_report"] = {"checks": {"clear_audio": True, "correct_framing": True}}
        add_measured_media_quality(candidate)
        self.assertEqual(candidate["engagement_score"], 100)
        self.assertEqual(candidate["editorial"]["score_breakdown"], WEIGHTS)

    def test_padding_never_borrows_neighbor_dialogue(self):
        sentences = [
            {"start": 0.0, "end": 4.75, "text": "The trailer comes out next month."},
            {"start": 5.0, "end": 11.6, "text": "We fixed the power supply by replacing a damaged fuse."},
            {"start": 12.0, "end": 15.0, "text": "Today we released the recording."},
        ]
        clip, = validate_and_repair_candidates(
            [{"start_time": 5.2, "end_time": 11.2}], sentences, 3, 20,
            media_duration=15, pre_roll=2, post_roll=2, scene_cuts=[4.9, 11.9],
        )
        self.assertEqual((clip["start_time"], clip["end_time"]), (4.9, 11.9))
        self.assertEqual(clip["transcript_excerpt"], sentences[1]["text"])

    def test_attaches_a_short_reaction_but_stops_at_the_next_topic(self):
        sentences = [
            {"start": 0.0, "end": 5.0, "text": "They found the missing medal in the attic."},
            {"start": 5.3, "end": 7.0, "text": "No way, I thought it was lost."},
            {"start": 10.0, "end": 12.0, "text": "Next up is the weather forecast."},
        ]
        clip, = validate_and_repair_candidates(
            [{"start_time": 0, "end_time": 5}], sentences, 3, 15, media_duration=12,
        )
        self.assertEqual(clip["end_time"], 7.0)

    def test_candidate_parser_ignores_bracketed_comments_before_json(self):
        text = '[Editorial note]\n' + json.dumps([{"start_time": 4, "end_time": 12}])
        self.assertEqual(interest_detector._parse_candidate_response(text), [{"start_time": 4, "end_time": 12}])

    def test_caption_speaker_turns_do_not_merge_separate_speakers(self):
        segments = [
            {"start": 0.0, "end": 3.0, "text": "What did you change", "speaker": "Speaker 1"},
            {"start": 3.1, "end": 8.0, "text": "We replaced the fuse.", "speaker": "Speaker 2"},
        ]
        labeled, source = identify_speakers(segments, None)
        turns = interest_detector._merge_to_sentences(labeled)
        self.assertEqual(source, "caption_turns")
        self.assertEqual([turn["speaker"] for turn in turns], ["Speaker 1", "Speaker 2"])

    def test_rejects_media_with_wrong_timeline_or_dimensions(self):
        probe = {
            "format": {"duration": "6.0"},
            "streams": [
                {"codec_type": "video", "width": 720, "height": 1280},
                {"codec_type": "audio"},
            ],
        }
        with TemporaryDirectory() as directory:
            video = Path(directory) / "clip.mp4"
            video.write_bytes(b"0" * 9000)
            with patch(
                "app.services.clipping.quality_checker.subprocess.run",
                return_value=SimpleNamespace(returncode=0, stdout=json.dumps(probe)),
            ):
                result = verify_rendered_clip(
                    str(video), None, "9:16", 8.0, False, True,
                    precomputed_mean_db=-20, expected_size=(1080, 1920),
                )
        self.assertFalse(result["passed"])
        self.assertFalse(result["checks"]["render_duration"])
        self.assertFalse(result["checks"]["correct_framing"])


class WholeTranscriptTests(unittest.IsolatedAsyncioTestCase):
    async def test_long_recordings_do_not_skip_chunks(self):
        segments = [
            {"start": index * 64.0, "end": index * 64.0 + 60.0, "text": f"chapter-{index:02d} " + "x" * 14000}
            for index in range(29)
        ]
        provider = AsyncMock(return_value=[])
        with patch.object(interest_detector.settings, "GOOGLE_API_KEY", "test-only"), patch.object(
            interest_detector.settings, "LLM_PROVIDER", "gemini",
        ), patch.object(interest_detector, "_call_gemini", provider):
            await interest_detector.analyze_with_llm(segments, 1, 15, 60)

        prompts = " ".join(call.args[0] for call in provider.await_args_list)
        self.assertEqual(provider.await_count, 29)
        self.assertTrue(all(f"chapter-{index:02d}" in prompts for index in range(29)))

    async def test_failed_chapter_uses_full_transcript_fallback(self):
        segments = [
            {"start": 0, "end": 10, "text": "ok " * 5000},
            {"start": 11, "end": 20, "text": "later " * 3000},
        ]
        provider = AsyncMock(side_effect=[
            [{"start_time": 0, "end_time": 10}],
            TimeoutError("provider unavailable"),
        ])
        with patch.object(interest_detector.settings, "GOOGLE_API_KEY", "test-only"), patch.object(
            interest_detector.settings, "LLM_PROVIDER", "gemini",
        ), patch.object(interest_detector, "_call_gemini", provider):
            self.assertEqual(await interest_detector.analyze_with_llm(segments, 1, 3, 22), [])

    async def test_a_short_model_shortlist_can_use_context_checked_reserves(self):
        transcript = {"segments": [
            {"start": 0, "end": 10, "text": "The boiler was overheating."},
            {"start": 11, "end": 20, "text": "Replacing the valve fixed it."},
            {"start": 30, "end": 40, "text": "The second machine was offline."},
            {"start": 41, "end": 50, "text": "A loose fuse stopped it."},
        ]}
        candidate = {"start_time": 0, "end_time": 20, "title": "Repair",
                     "editorial_ratings": {"context": 9, "audience_interest": 9}}
        with patch.object(interest_detector, "analyze_with_llm", new=AsyncMock(return_value=[candidate])):
            clips = await interest_detector.analyze_transcript(transcript, 50, 15, 25, max_clips=2)
        self.assertEqual(len(clips), 2)
        self.assertTrue(all(clip["pre_quality_checks"]["complete_sentences"] for clip in clips))
