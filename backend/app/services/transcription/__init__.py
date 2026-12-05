"""ClipForge AI - Audio Extraction & Caption Service"""
import asyncio
import os
import subprocess
from app.core.config import settings
from app.services.transcription.subtitle_parser import parse_subtitle_file


def _run_extract_audio(video_path: str, audio_path: str) -> str:
    """Blocking FFmpeg audio extraction executed in worker thread."""
    cmd = [
        "ffmpeg", "-i", video_path,
        "-vn",                    # No video
        "-acodec", "pcm_s16le",   # PCM 16-bit
        "-ar", "16000",           # 16kHz sample rate (optimal for Whisper)
        "-ac", "1",               # Mono
        "-y",                     # Overwrite
        audio_path,
    ]

    try:
        result = subprocess.run(
            cmd, capture_output=True, text=True, timeout=1800
        )
        if result.returncode != 0:
            raise RuntimeError(f"FFmpeg audio extraction failed: {result.stderr[:500]}")
    except FileNotFoundError:
        raise RuntimeError(
            "FFmpeg not found. Install FFmpeg: https://ffmpeg.org/download.html\n"
            "Windows: winget install Gyan.FFmpeg  OR  choco install ffmpeg"
        )

    if not os.path.exists(audio_path):
        raise RuntimeError("Audio extraction produced no output file")

    return audio_path


async def extract_audio(video_path: str, project_id: str) -> str:
    """Extract audio from video using FFmpeg without blocking the event loop (cached if present)."""
    output_dir = settings.upload_path / project_id
    output_dir.mkdir(parents=True, exist_ok=True)
    audio_path = str(output_dir / "audio.wav")
    if os.path.exists(audio_path) and os.path.getsize(audio_path) > 4096:
        return audio_path
    return await asyncio.to_thread(_run_extract_audio, video_path, audio_path)


__all__ = ["extract_audio", "parse_subtitle_file"]
