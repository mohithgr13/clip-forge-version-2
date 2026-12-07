import unittest
from unittest.mock import AsyncMock, patch

from app.services.analysis.interest_detector import analyze_transcript


class ClipContextTests(unittest.IsolatedAsyncioTestCase):
    async def select(self, segments, clip, *, minimum=3, maximum=30):
        suggestions = [clip] if clip is not None else []
        with patch(
            "app.services.analysis.interest_detector.analyze_with_llm",
            new=AsyncMock(return_value=suggestions),
        ) as analyze:
            result = await analyze_transcript(
                {"segments": segments},
                duration=segments[-1]["end"],
                min_duration=minimum,
                max_duration=maximum,
                max_clips=1,
            )
            if segments:
                analyze.assert_awaited_once()
        return result

    async def test_repairs_a_mid_sentence_cut_and_keeps_the_example(self):
        segments = [
            {"start": 1.0, "end": 3.0, "text": "Why did the microphone stop working?"},
            {"start": 3.2, "end": 5.5, "text": "Because of that loose cable,"},
            {"start": 5.5, "end": 9.8, "text": "we lost all audio from the guest."},
            {"start": 10.0, "end": 13.0, "text": "Let me give you an example from the interview."},
            {"start": 13.1, "end": 19.2, "text": "Moving the cable muted the guest during the intro."},
            {"start": 22.0, "end": 25.0, "text": "Now let's talk about lighting."},
        ]
        clip, = await self.select(segments, {"start_time": 4, "end_time": 11, "title": "A microphone fault"})
        self.assertEqual((clip["start_time"], clip["end_time"]), (1.0, 19.2))
        self.assertIn("muted the guest", clip["transcript_excerpt"])
        self.assertNotIn("lighting", clip["transcript_excerpt"])

    async def test_word_timestamps_keep_separate_sentences_inside_one_cue(self):
        text = "Welcome back. The motor overheated under load."
        tokens = text.split()
        segments = [{
            "start": 0.0, "end": 8.0, "text": text,
            "words": [
                {"word": token, "start": float(i), "end": i + 0.8} for i, token in enumerate(tokens)
            ],
        }]
        clip, = await self.select(segments, {"start_time": 3.5, "end_time": 6.5})
        self.assertEqual((clip["start_time"], clip["end_time"]), (2.0, 8.0))
        self.assertEqual(clip["transcript_excerpt"], "The motor overheated under load.")

    async def test_rejects_a_story_that_cannot_fit_in_the_length_limit(self):
        segments = [
            {"start": 0.0, "end": 10.0, "text": "What happened after the power went out?"},
            {"start": 10.1, "end": 20.0, "text": "And then we ran downstairs to check the main panel."},
            {"start": 20.1, "end": 30.0, "text": "That's why we installed a backup circuit to keep the lights on."},
        ]
        self.assertEqual(await self.select(segments, {"start_time": 10, "end_time": 18}, maximum=18), [])

    async def test_local_analysis_keeps_the_question_and_its_answer(self):
        segments = [
            {"start": 0.0, "end": 4.0, "text": "Why did we replace the battery?"},
            {"start": 4.1, "end": 12.0, "text": "It could only hold a charge for five minutes."},
        ]
        clip, = await self.select(segments, None)
        self.assertEqual((clip["start_time"], clip["end_time"]), (0.0, 12.0))

    async def test_rejects_a_clip_that_ends_on_an_unfinished_phrase(self):
        segments = [
            {"start": 0.0, "end": 9.0, "text": "I was about to explain the problem, but"},
        ]
        self.assertEqual(await self.select(segments, {"start_time": 0, "end_time": 9}), [])

    async def test_preserves_visual_highlights_without_a_transcript(self):
        clip, = await analyze_transcript({"segments": []}, duration=12, max_clips=1)
        self.assertEqual((clip["start_time"], clip["end_time"]), (0.0, 12.0))


if __name__ == "__main__":
    unittest.main()
