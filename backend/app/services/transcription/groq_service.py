"""Optional Groq speech recognition using bounded WAV chunks and real word timestamps."""
import asyncio
from collections import Counter
from io import BytesIO
from math import isfinite
import wave

import httpx

from app.core.config import settings
from app.services.transcription.whisper_service import (
    _LANG_NAME_ALIASES,
    merge_chunk_transcripts,
)

_SAMPLE_RATE = 16000
_CHUNK_SECONDS = 480
_OVERLAP_SECONDS = 2
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}
_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions"


class CloudTranscriptionUnavailable(Exception):
    """Use the regular local transcription path."""


def _language_code(value):
    raw = str(value or "").strip().lower()
    if raw in _LANG_NAME_ALIASES:
        return _LANG_NAME_ALIASES[raw]
    return raw if raw.isascii() and raw.isalpha() and len(raw) in (2, 3) else None


def _read_chunk(path, start_frame, count):
    with wave.open(path, "rb") as reader:
        reader.setpos(start_frame)
        pcm = reader.readframes(count)
    if len(pcm) != count * 2:
        raise CloudTranscriptionUnavailable("Incomplete source audio chunk")
    with BytesIO() as output:
        with wave.open(output, "wb") as writer:
            writer.setparams((1, 2, _SAMPLE_RATE, 0, "NONE", "not compressed"))
            writer.writeframes(pcm)
        return output.getvalue()


def _timed_rows(payload, section, duration):
    rows = payload.get(section)
    if not isinstance(rows, list):
        raise CloudTranscriptionUnavailable(f"No {section} timestamps returned")
    timings = []
    for row in rows:
        try:
            start, end = float(row["start"]), float(row["end"])
        except (KeyError, TypeError, ValueError) as exc:
            raise CloudTranscriptionUnavailable("Malformed speech timestamps") from exc
        if (
            not isfinite(start) or not isfinite(end)
            or start < -0.05 or end > duration + 0.1 or end < start
        ):
            raise CloudTranscriptionUnavailable("Speech timestamp outside its audio chunk")
        start, end = max(0.0, start), min(duration, end)
        if end > start or section == "words":
            timings.append((start, end, row))
    return sorted(timings, key=lambda item: item[:2])


def _parse_chunk(payload, start_frame, count):
    duration = count / _SAMPLE_RATE
    try:
        reported_duration = float(payload.get("duration", duration))
    except (TypeError, ValueError) as exc:
        raise CloudTranscriptionUnavailable("Invalid audio duration returned") from exc
    if not isfinite(reported_duration) or abs(reported_duration - duration) > 1.0:
        raise CloudTranscriptionUnavailable("Provider did not acknowledge the full audio chunk")

    if not payload.get("segments") and not payload.get("words") and not str(payload.get("text") or "").strip():
        return None, []
    segments = _timed_rows(payload, "segments", duration)
    words = _timed_rows(payload, "words", duration)
    language = _language_code(payload.get("language"))
    if not segments or not words or not language:
        raise CloudTranscriptionUnavailable("Incomplete word-timed transcript")
    offset = start_frame / _SAMPLE_RATE
    output = []
    word_index = 0
    for start, end, segment in segments:
        timed_words = []
        while word_index < len(words):
            word_start, word_end, word = words[word_index]
            midpoint = (word_start + word_end) / 2
            if midpoint > end + 0.015:
                break
            if midpoint >= start - 0.015:
                token = str(word.get("word") or "").strip()
                clipped_start = max(start, word_start)
                clipped_end = min(end, word_end)
                if token and clipped_end >= clipped_start:
                    timed_words.append({
                        "word": token, "start": offset + clipped_start,
                        "end": offset + clipped_end,
                    })
            word_index += 1
        text = str(segment.get("text") or "").strip()
        if text:
            if not timed_words:
                raise CloudTranscriptionUnavailable("A spoken segment was missing word timestamps")
            output.append({
                "start": offset + start, "end": offset + end, "text": text,
                "source_language": language, "words": timed_words,
            })
    if not output or word_index < len(words):
        raise CloudTranscriptionUnavailable("Could not align the returned words")
    return language, output


async def _request_chunk(client, audio_path, start, count):
    file_bytes = await asyncio.to_thread(_read_chunk, audio_path, start, count)
    for attempt in range(3):
        response = await client.post(
            _ENDPOINT,
            files={"file": ("speech.wav", file_bytes, "audio/wav")},
            data={
                "model": "whisper-large-v3-turbo",
                "temperature": "0",
                "response_format": "verbose_json",
                "timestamp_granularities[]": ["segment", "word"],
            },
        )
        if response.status_code not in _RETRYABLE_STATUS or attempt == 2:
            response.raise_for_status()
            return _parse_chunk(response.json(), start, count)
        delay = float(2 ** attempt)
        retry_after = response.headers.get("retry-after", "")
        try:
            provider_delay = float(retry_after)
        except ValueError:
            provider_delay = 0.0
        if isfinite(provider_delay):
            delay = max(delay, provider_delay)
        # A retry must fit the job's cloud transcription budget.
        if delay >= settings.GROQ_TRANSCRIPTION_TIMEOUT_SECONDS:
            response.raise_for_status()
        await asyncio.sleep(delay)


async def transcribe_with_groq(audio_path, target_language, progress_callback=None):
    """Transcribe every window before returning. Local Whisper handles translation."""
    with wave.open(audio_path, "rb") as reader:
        if (reader.getframerate(), reader.getnchannels(), reader.getsampwidth()) != (_SAMPLE_RATE, 1, 2):
            raise CloudTranscriptionUnavailable("Expected mono 16 kHz PCM audio")
        frames = reader.getnframes()
    if not frames:
        raise CloudTranscriptionUnavailable("Audio file is empty")

    stride = _CHUNK_SECONDS * _SAMPLE_RATE
    overlap = _OVERLAP_SECONDS * _SAMPLE_RATE
    windows = [
        (max(0, start - overlap), min(frames, start + stride) - max(0, start - overlap))
        for start in range(0, frames, stride)
    ]
    total = frames / _SAMPLE_RATE
    chunks = {}
    languages = Counter()
    processed_frames = 0
    segment_count = 0
    pending = iter(enumerate(windows))
    workers = min(len(windows), max(1, min(8, settings.GROQ_TRANSCRIPTION_CONCURRENCY)))
    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {settings.GROQ_API_KEY.strip()}"},
        timeout=httpx.Timeout(65, connect=8),
    ) as client:
        async def transcribe_windows():
            nonlocal processed_frames, segment_count
            for index, (start, count) in pending:
                language, segments = await _request_chunk(client, audio_path, start, count)
                if language and target_language != "original" and language != target_language:
                    raise CloudTranscriptionUnavailable("Caption translation requires the local transcription path")
                chunks[index] = segments
                if language:
                    languages[language] += sum(segment["end"] - segment["start"] for segment in segments)
                processed_frames += start + count - index * stride
                segment_count += len(segments)
                if progress_callback:
                    processed = processed_frames / _SAMPLE_RATE
                    progress_callback(processed / total, processed, total, segment_count)

        tasks = [asyncio.create_task(transcribe_windows()) for _ in range(workers)]
        try:
            await asyncio.gather(*tasks)
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    if len(languages) > 1:
        raise CloudTranscriptionUnavailable("Mixed-language chunks require the local transcription path")
    language = next(iter(languages), "en" if target_language == "original" else target_language)
    transcript = merge_chunk_transcripts(chunks, language=language, detected_language=language, preserve_text=True)
    if languages and not transcript["segments"]:
        raise CloudTranscriptionUnavailable("No speech survived transcript validation")
    transcript["transcription_provider"] = "groq"
    return transcript
