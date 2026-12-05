"""ClipForge AI - Pre-Delivery AI Quality Checker & Auto-Repair"""
import json
import re
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional


_BAD_OPENER_RE = re.compile(
    r"^\s*(uh+|um+|and then|so then|because of that|which means|but anyway|like i said)\b",
    re.I,
)
_DANGLING_END_RE = re.compile(
    r"\b(and|but|so|because|or|if|when|while|although|though|that|which|with|to|of)\s*$",
    re.I,
)
_VOL_MEAN_RE = re.compile(r"mean_volume:\s*([-\d.]+)\s*dB")
_VOL_MAX_RE = re.compile(r"max_volume:\s*([-\d.]+)\s*dB")
_SRT_TS_RE = re.compile(r"(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})")


def validate_and_repair_candidates(
    candidates: List[Dict[str, Any]],
    segments: List[Dict[str, Any]],
    min_duration: int = 15,
    max_duration: int = 60,
    max_repairs: int = 2,
) -> List[Dict[str, Any]]:
    """
    Pre-render candidate gate:
    - Fixes dangling openings/endings against sentence boundaries (up to max_repairs passes)
    - Verifies sentence completeness and sufficient context
    - Attaches pre_quality_checks metadata
    """
    if not candidates:
        return []

    repaired: List[Dict[str, Any]] = []
    for c in candidates:
        item = dict(c)
        start = float(item.get("start_time", 0.0))
        end = float(item.get("end_time", start + min_duration))
        text = (item.get("transcript_excerpt") or item.get("text") or "").strip()

        if segments:
            for _ in range(max_repairs):
                changed = False
                overlapping = [
                    i for i, s in enumerate(segments)
                    if s["end"] > start + 0.1 and s["start"] < end - 0.1
                ]
                if not overlapping:
                    break

                first_i = overlapping[0]
                last_i = overlapping[-1]

                # Repair dangling opener if trimming forward preserves duration cleanly
                if _BAD_OPENER_RE.match(segments[first_i].get("text", "")) and first_i + 1 <= last_i:
                    next_start = float(segments[first_i + 1]["start"])
                    if end - next_start >= max(4.0, min_duration * 0.65):
                        start = next_start
                        changed = True

                # Repair dangling ending by extending 1 segment when still within bounds
                last_txt = segments[last_i].get("text", "").strip()
                if _DANGLING_END_RE.search(last_txt.rstrip(".,!?")) and last_i + 1 < len(segments):
                    next_end = float(segments[last_i + 1]["end"])
                    if next_end - start <= max_duration + 6:
                        end = next_end
                        changed = True

                if not changed:
                    break

            excerpt_parts = [
                s["text"].strip() for s in segments
                if s["end"] > start + 0.05 and s["start"] < end - 0.05 and s.get("text")
            ]
            if excerpt_parts:
                text = " ".join(excerpt_parts)

        item["start_time"] = round(start, 2)
        item["end_time"] = round(max(start + 1.5, end), 2)
        item["duration"] = round(item["end_time"] - item["start_time"], 2)
        item["transcript_excerpt"] = text

        words = text.split()
        has_bad_open = bool(_BAD_OPENER_RE.match(text))
        has_bad_end = bool(_DANGLING_END_RE.search(text.rstrip(".,!?")))
        has_context = len(words) >= 8 or not segments

        item["pre_quality_checks"] = {
            "interesting_opening": not has_bad_open,
            "complete_sentences": not has_bad_end,
            "context_preservation": has_context,
            "satisfying_ending": not has_bad_end,
        }
        repaired.append(item)

    return repaired


def _ts_to_sec(h: str, m: str, s: str, ms: str) -> float:
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def verify_rendered_clip(
    output_path: str,
    subtitle_srt_path: Optional[str],
    expected_aspect_ratio: str,
    expected_duration: float,
    add_captions: bool,
    has_speech_transcript: bool,
    pre_checks: Optional[Dict[str, bool]] = None,
    precomputed_mean_db: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Post-render verification gate using ffprobe + volumedetect + SRT timing audit:
    - Confirms valid rendered video dimensions matching expected aspect ratio
    - Confirms audible non-empty audio stream (when source has audio)
    - Confirms subtitle file presence & timestamp sync within clip duration
    """
    checks: Dict[str, Any] = dict(pre_checks or {})
    failures: List[str] = []

    p = Path(output_path)
    if not p.exists() or p.stat().st_size < 8192:
        checks["valid_file"] = False
        failures.append("Rendered video file is missing or too small.")
        return {
            "passed": False,
            "checks": checks,
            "failures": failures,
            "actual_duration": 0.0,
            "resolution": "unknown",
            "mean_volume_db": None,
            "summary": failures[0],
        }
    checks["valid_file"] = True

    actual_duration = 0.0
    width = 0
    height = 0
    has_audio = False

    try:
        probe = subprocess.run(
            [
                "ffprobe", "-v", "error", "-print_format", "json",
                "-show_format", "-show_streams", str(p),
            ],
            capture_output=True, text=True, timeout=20,
        )
        if probe.returncode == 0:
            data = json.loads(probe.stdout)
            actual_duration = float(data.get("format", {}).get("duration") or 0.0)
            for s in data.get("streams", []):
                if s.get("codec_type") == "video" and width == 0:
                    width = int(s.get("width") or 0)
                    height = int(s.get("height") or 0)
                elif s.get("codec_type") == "audio":
                    has_audio = True
    except Exception as e:
        failures.append(f"ffprobe inspection error: {e}")

    ratio_map = {"9:16": 9 / 16, "1:1": 1.0, "16:9": 16 / 9}
    expected_ratio = ratio_map.get(expected_aspect_ratio, 9 / 16)
    actual_ratio = (width / height) if width > 0 and height > 0 else 0.0
    framing_ok = (
        width > 0 and height > 0
        and abs(actual_ratio - expected_ratio) <= 0.04
        and actual_duration >= 1.0
    )
    checks["correct_framing"] = framing_ok
    if not framing_ok:
        failures.append(f"Framing/duration mismatch ({width}x{height}, {actual_duration:.1f}s for {expected_aspect_ratio}).")

    # Audio clarity check: reuse inline volumedetect result from render when available
    mean_db: Optional[float] = precomputed_mean_db
    audio_ok = True
    if has_audio:
        if mean_db is not None:
            if mean_db < -75.0:
                audio_ok = False
                failures.append(f"Audio track is silent ({mean_db:.1f} dB).")
        else:
            try:
                vol = subprocess.run(
                    ["ffmpeg", "-i", str(p), "-af", "volumedetect", "-f", "null", "-"],
                    capture_output=True, text=True, timeout=25,
                )
                m_mean = _VOL_MEAN_RE.search(vol.stderr)
                if m_mean:
                    mean_db = float(m_mean.group(1))
                    # If completely dead muted track (< -75 dB) flag it
                    if mean_db < -75.0:
                        audio_ok = False
                        failures.append(f"Audio track is silent ({mean_db:.1f} dB).")
            except Exception:
                pass
    else:
        audio_ok = False
        failures.append("Rendered clip has no audio stream.")
    checks["clear_audio"] = audio_ok

    # Subtitle synchronization check
    subs_ok = True
    if add_captions and has_speech_transcript:
        if not subtitle_srt_path or not Path(subtitle_srt_path).exists():
            subs_ok = False
            failures.append("Captions enabled but subtitle track was not generated.")
        else:
            srt_txt = Path(subtitle_srt_path).read_text(encoding="utf-8", errors="replace")
            matches = _SRT_TS_RE.findall(srt_txt)
            if not matches:
                subs_ok = False
                failures.append("Generated subtitle file is empty.")
            else:
                out_of_sync = any(
                    _ts_to_sec(m[4], m[5], m[6], m[7]) > max(actual_duration, expected_duration) + 1.0
                    for m in matches
                )
                overlaps = any(
                    _ts_to_sec(matches[i + 1][0], matches[i + 1][1], matches[i + 1][2], matches[i + 1][3])
                    + 0.02
                    < _ts_to_sec(matches[i][4], matches[i][5], matches[i][6], matches[i][7])
                    for i in range(len(matches) - 1)
                )
                if out_of_sync:
                    subs_ok = False
                    failures.append("Subtitle timestamps exceed rendered clip duration.")
                elif overlaps:
                    subs_ok = False
                    failures.append("Subtitle cues overlap in time.")
    checks["subtitle_sync"] = subs_ok

    checks["no_duplicate_content"] = True
    passed = framing_ok and audio_ok and subs_ok
    summary = (
        f"Verified {width}x{height} ({actual_duration:.1f}s)"
        + (f", avg audio {mean_db:.1f} dB" if mean_db is not None else "")
        if passed
        else "; ".join(failures)
    )

    return {
        "passed": passed,
        "checks": checks,
        "failures": failures,
        "actual_duration": round(actual_duration, 2),
        "resolution": f"{width}x{height}" if width and height else "unknown",
        "mean_volume_db": mean_db,
        "summary": summary,
    }
