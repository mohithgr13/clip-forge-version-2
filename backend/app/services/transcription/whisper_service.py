"""ClipForge AI - Whisper Transcription Service

Uses faster-whisper for CPU-friendly speech-to-text.
Loads 16kHz mono WAV into numpy directly (bypassing PyAV version issues),
uses tuned fast decoding settings, and streams segment progress callbacks.
"""
import asyncio
import os
import threading
import time
import wave
from typing import Any, Callable, Dict, Optional
import numpy as np
from app.core.config import settings

_whisper_models: Dict[str, Any] = {}
_model_lock = threading.Lock()


def _get_whisper_model(model_size: Optional[str] = None):
    """Lazily initialize and cache the WhisperModel singleton per size."""
    size = model_size or settings.WHISPER_MODEL_SIZE
    with _model_lock:
        if size not in _whisper_models:
            from faster_whisper import WhisperModel
            cpu_count = os.cpu_count() or 2
            cpu_threads = 2 if cpu_count <= 4 else min(8, cpu_count // 2)
            _whisper_models[size] = WhisperModel(
                size,
                device=settings.WHISPER_DEVICE,
                compute_type=settings.WHISPER_COMPUTE_TYPE,
                cpu_threads=cpu_threads,
            )
        return _whisper_models[size]


def _load_wav_float32(wav_path: str) -> np.ndarray:
    """Load 16kHz mono 16-bit PCM WAV file into float32 numpy array."""
    with wave.open(wav_path, "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())

    if sampwidth != 2:
        raise RuntimeError(f"Unsupported WAV sample width: {sampwidth * 8}-bit")

    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    if framerate != 16000 and len(audio) > 0:
        from scipy.signal import resample_poly
        from math import gcd
        g = gcd(16000, framerate)
        audio = resample_poly(audio, 16000 // g, framerate // g).astype(np.float32)
    return audio


def _collect_segments(
    segments_gen,
    info,
    total_duration: float,
    progress_callback: Optional[Callable[[float, float, float, int], None]] = None,
) -> Dict[str, Any]:
    segments = []
    full_text_parts = []
    last_report = 0.0

    for seg in segments_gen:
        text_clean = seg.text.strip()
        if not text_clean:
            continue

        words = []
        if getattr(seg, "words", None):
            words = [
                {
                    "word": w.word,
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3),
                    "probability": round(float(w.probability), 3),
                }
                for w in seg.words
            ]

        segment_data = {
            "start": round(float(seg.start), 3),
            "end": round(float(seg.end), 3),
            "text": text_clean,
            "confidence": round(float(getattr(seg, "avg_logprob", 0.0)), 3),
            "words": words,
        }
        segments.append(segment_data)
        full_text_parts.append(text_clean)

        if progress_callback and total_duration > 0:
            now = time.monotonic()
            if now - last_report >= 1.0:
                last_report = now
                frac = min(1.0, max(0.0, float(seg.end) / total_duration))
                progress_callback(frac, float(seg.end), total_duration, len(segments))

    if progress_callback and total_duration > 0:
        progress_callback(1.0, total_duration, total_duration, len(segments))

    return {
        "language": getattr(info, "language", "en") or "en",
        "segments": segments,
        "full_text": " ".join(full_text_parts),
    }


def _transcribe_sync(
    audio_path: str,
    progress_callback: Optional[Callable[[float, float, float, int], None]] = None,
) -> Dict[str, Any]:
    """Run blocking faster-whisper inference with fast CPU settings."""
    try:
        model = _get_whisper_model()
        audio_data = _load_wav_float32(audio_path)
        total_duration = len(audio_data) / 16000.0

        if len(audio_data) == 0 or float(np.max(np.abs(audio_data))) < 1e-4:
            return {"language": "en", "segments": [], "full_text": ""}

        common_kwargs = dict(
            beam_size=1,
            best_of=1,
            word_timestamps=False,
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
            compression_ratio_threshold=2.4,
        )

        try:
            segments_gen, info = model.transcribe(
                audio_data,
                vad_filter=True,
                vad_parameters=dict(
                    min_silence_duration_ms=500,
                    speech_pad_ms=300,
                ),
                **common_kwargs,
            )
            return _collect_segments(segments_gen, info, total_duration, progress_callback)
        except ValueError as vad_err:
            if "concatenate" in str(vad_err).lower():
                segments_gen, info = model.transcribe(
                    audio_data,
                    vad_filter=False,
                    **common_kwargs,
                )
                return _collect_segments(segments_gen, info, total_duration, progress_callback)
            raise

    except ImportError:
        raise RuntimeError(
            "faster-whisper not installed. Run: pip install faster-whisper\n"
            "Or install from requirements.txt: pip install -r requirements.txt"
        )
    except Exception as e:
        msg = str(e).lower()
        if "model" in msg or "download" in msg or "huggingface" in msg or "connection" in msg:
            raise RuntimeError(
                f"Whisper model '{settings.WHISPER_MODEL_SIZE}' could not be loaded. "
                f"Ensure you have internet access for first-time model download. Error: {e}"
            )
        raise


async def transcribe_audio(
    audio_path: str,
    progress_callback: Optional[Callable[[float, float, float, int], None]] = None,
) -> Dict[str, Any]:
    """Transcribe audio file using faster-whisper off the asyncio event loop."""
    return await asyncio.to_thread(_transcribe_sync, audio_path, progress_callback)
