"""ClipForge AI - Clip Generation Service

Extracts and renders short clips from source video using FFmpeg:
- Smart aspect ratio reframing (9:16 vertical 720x1280, 1:1 square 720x720, 16:9 1280x720)
- Early fps=30 filter & -preset superfast for rapid CPU rendering
- Visual color presets (podcast, gaming, motivational, cinematic, funny, educational)
- 4-word dynamic ASS & SRT subtitles burned in cleanly
- Per-clip progress callbacks & non-blocking execution via asyncio.to_thread
"""
import asyncio
import os
import subprocess
from pathlib import Path
from typing import Callable, Dict, List, Optional, Any
from app.core.config import settings


def _escape_ffmpeg_filter_path(path_str: str) -> str:
    """Escape a filesystem path for FFmpeg subtitles/ass filter on Windows & POSIX."""
    resolved = str(Path(path_str).resolve()).replace("\\", "/")
    resolved = resolved.replace(":", "\\:").replace("'", "\\'")
    return resolved


def _ass_timestamp(seconds: float) -> str:
    """Convert seconds to ASS timestamp H:MM:SS.cs."""
    seconds = max(0.0, seconds)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    cs = int((seconds % 1) * 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _srt_timestamp(seconds: float) -> str:
    """Convert seconds to SRT timestamp HH:MM:SS,mmm."""
    seconds = max(0.0, seconds)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int((seconds % 1) * 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _split_text_to_chunks(text: str, start_rel: float, end_rel: float, group_size: int = 4) -> List[Dict[str, Any]]:
    """Split a segment text into short multi-word caption chunks with proportional timing."""
    words = text.strip().split()
    if not words:
        return []
    dur = max(0.4, end_rel - start_rel)
    if len(words) <= group_size:
        return [{"start": start_rel, "end": start_rel + dur, "text": " ".join(words)}]

    groups = [" ".join(words[i:i + group_size]) for i in range(0, len(words), group_size)]
    total_chars = sum(max(1, len(g)) for g in groups)
    chunks: List[Dict[str, Any]] = []
    cursor = start_rel
    for idx, grp in enumerate(groups):
        if idx == len(groups) - 1:
            grp_end = start_rel + dur
        else:
            share = max(1, len(grp)) / total_chars
            grp_end = cursor + max(0.35, dur * share)
            grp_end = min(start_rel + dur, grp_end)
        if grp_end > cursor:
            chunks.append({"start": cursor, "end": grp_end, "text": grp})
        cursor = grp_end
    return chunks


def _build_caption_chunks(
    transcript: Optional[Dict],
    clip_start: float,
    clip_end: float,
    fallback_text: str = "",
) -> List[Dict[str, Any]]:
    """Build 3-4 word caption phrases timed to the clip."""
    chunks: List[Dict[str, Any]] = []
    segments = (transcript or {}).get("segments", [])
    clip_dur = max(1.0, clip_end - clip_start)

    all_words = []
    for seg in segments:
        if seg["end"] <= clip_start or seg["start"] >= clip_end:
            continue
        if seg.get("words"):
            for w in seg["words"]:
                if w["end"] > clip_start and w["start"] < clip_end:
                    all_words.append(w)
        else:
            start_rel = max(0.0, seg["start"] - clip_start)
            end_rel = min(clip_dur, seg["end"] - clip_start)
            seg_text = seg.get("text", "").strip()
            if end_rel > start_rel and seg_text:
                chunks.extend(_split_text_to_chunks(seg_text, start_rel, end_rel, group_size=4))

    if all_words:
        group_size = 4
        for idx in range(0, len(all_words), group_size):
            group = all_words[idx:idx + group_size]
            phrase = "".join(w["word"] for w in group).strip()
            if not phrase:
                continue
            s_rel = max(0.0, float(group[0]["start"]) - clip_start)
            e_rel = min(clip_dur, float(group[-1]["end"]) - clip_start)
            if e_rel <= s_rel:
                e_rel = min(clip_dur, s_rel + 0.8)
            chunks.append({"start": s_rel, "end": e_rel, "text": phrase})

    if not chunks and fallback_text.strip():
        chunks.extend(_split_text_to_chunks(fallback_text.strip()[:160], 0.0, clip_dur, group_size=4))

    return chunks


def _generate_subtitles(
    transcript: Optional[Dict],
    clip_start: float,
    clip_end: float,
    output_dir: Path,
    stem: str,
    aspect_ratio: str,
    fallback_text: str = "",
) -> Dict[str, Optional[str]]:
    """Generate both SRT and styled ASS subtitle files for a clip."""
    chunks = _build_caption_chunks(transcript, clip_start, clip_end, fallback_text)
    if not chunks:
        return {"srt_path": None, "ass_path": None}

    srt_path = output_dir / f"{stem}.srt"
    srt_lines = []
    for idx, c in enumerate(chunks, start=1):
        srt_lines.append(str(idx))
        srt_lines.append(f"{_srt_timestamp(c['start'])} --> {_srt_timestamp(c['end'])}")
        srt_lines.append(c["text"])
        srt_lines.append("")
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    # Styled ASS sized for 720p target canvas
    if aspect_ratio == "9:16":
        play_res_x, play_res_y, font_size, margin_v = 720, 1280, 44, 175
    elif aspect_ratio == "1:1":
        play_res_x, play_res_y, font_size, margin_v = 720, 720, 36, 75
    else:
        play_res_x, play_res_y, font_size, margin_v = 1280, 720, 38, 70

    ass_header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {play_res_x}
PlayResY: {play_res_y}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,{font_size},&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,30,30,{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for c in chunks:
        safe_txt = c["text"].replace("\n", " ").replace("{", "(").replace("}", ")")
        events.append(
            f"Dialogue: 0,{_ass_timestamp(c['start'])},{_ass_timestamp(c['end'])},Default,,0,0,0,,{safe_txt}"
        )

    ass_path = output_dir / f"{stem}.ass"
    ass_path.write_text(ass_header + "\n".join(events), encoding="utf-8")

    return {"srt_path": str(srt_path), "ass_path": str(ass_path)}


def _build_video_filters(
    aspect_ratio: str,
    preset: str,
    add_zoom: bool = True,
    ass_path: Optional[str] = None,
) -> str:
    """Build fast FFmpeg video filter chain (drops >30fps before scaling)."""
    filters = ["fps=30"]

    if aspect_ratio == "9:16":
        if add_zoom:
            filters.append("scale=756:1344:force_original_aspect_ratio=increase")
            filters.append("crop=720:1280")
        else:
            filters.append("scale=720:1280:force_original_aspect_ratio=increase")
            filters.append("crop=720:1280")
    elif aspect_ratio == "1:1":
        filters.append("scale=720:720:force_original_aspect_ratio=increase")
        filters.append("crop=720:720")
    else:
        filters.append("scale=1280:720:force_original_aspect_ratio=decrease")
        filters.append("pad=1280:720:(ow-iw)/2:(oh-ih)/2")

    if preset == "cinematic":
        filters.append("eq=contrast=1.1:brightness=0.02:saturation=1.2")
    elif preset == "motivational":
        filters.append("eq=contrast=1.15:brightness=0.03:saturation=1.1")
    elif preset == "gaming":
        filters.append("eq=contrast=1.18:saturation=1.28")
    elif preset == "funny":
        filters.append("eq=brightness=0.04:saturation=1.12")
    elif preset == "educational":
        filters.append("eq=contrast=1.05:saturation=1.05")

    if ass_path and os.path.exists(ass_path):
        escaped = _escape_ffmpeg_filter_path(ass_path)
        filters.append(f"ass='{escaped}'")

    return ",".join(filters) if filters else "null"


def _generate_thumbnail(source_path: str, timestamp: float, output_path: str):
    """Generate a thumbnail from the video at a specific timestamp."""
    try:
        cmd = [
            "ffmpeg",
            "-ss", f"{max(0.0, timestamp):.2f}",
            "-i", source_path,
            "-vframes", "1",
            "-vf", "scale=480:-2",
            "-y",
            output_path,
        ]
        subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    except Exception:
        pass


def _render_clip_sync(
    source_path: str,
    start_time: float,
    end_time: float,
    output_path: str,
    thumbnail_path: str,
    output_dir: Path,
    stem: str,
    preset: str = "podcast",
    aspect_ratio: str = "9:16",
    add_captions: bool = True,
    add_zoom: bool = True,
    transcript: Optional[Dict] = None,
    fallback_text: str = "",
) -> Optional[str]:
    """Blocking FFmpeg render for a single clip with clean fallback."""
    duration = max(1.0, float(end_time) - float(start_time))

    sub_info = {"srt_path": None, "ass_path": None}
    if add_captions:
        sub_info = _generate_subtitles(
            transcript=transcript,
            clip_start=start_time,
            clip_end=end_time,
            output_dir=output_dir,
            stem=stem,
            aspect_ratio=aspect_ratio,
            fallback_text=fallback_text,
        )

    filters_with_subs = _build_video_filters(
        aspect_ratio=aspect_ratio,
        preset=preset,
        add_zoom=add_zoom,
        ass_path=sub_info["ass_path"] if add_captions else None,
    )

    def _run_ffmpeg(vf_str: str) -> subprocess.CompletedProcess:
        cmd = [
            "ffmpeg",
            "-ss", f"{start_time:.2f}",
            "-i", source_path,
            "-t", f"{duration:.2f}",
            "-vf", vf_str,
            "-c:v", "libx264",
            "-preset", "superfast",
            "-crf", "23",
            "-threads", "0",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "128k",
            "-movflags", "+faststart",
            "-y",
            output_path,
        ]
        return subprocess.run(cmd, capture_output=True, text=True, timeout=600)

    result = _run_ffmpeg(filters_with_subs)

    if result.returncode != 0:
        filters_no_subs = _build_video_filters(
            aspect_ratio=aspect_ratio,
            preset=preset,
            add_zoom=add_zoom,
            ass_path=None,
        )
        result = _run_ffmpeg(filters_no_subs)

    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg clip render failed: {result.stderr[:400]}")

    thumb_ts = min(start_time + min(1.0, duration * 0.25), max(0.0, end_time - 0.1))
    _generate_thumbnail(source_path, thumb_ts, thumbnail_path)

    return sub_info["srt_path"]


async def render_single_clip(
    source_path: str,
    project_id: str,
    clip_filename: str,
    thumb_filename: str,
    start_time: float,
    end_time: float,
    preset: str = "podcast",
    aspect_ratio: str = "9:16",
    add_captions: bool = True,
    add_zoom: bool = True,
    transcript: Optional[Dict] = None,
    fallback_text: str = "",
) -> Dict[str, Optional[str]]:
    """Render/re-render one clip asynchronously."""
    output_dir = settings.output_path / project_id
    output_dir.mkdir(parents=True, exist_ok=True)
    output_path = str(output_dir / clip_filename)
    thumbnail_path = str(output_dir / thumb_filename)
    stem = Path(clip_filename).stem

    srt_path = await asyncio.to_thread(
        _render_clip_sync,
        source_path,
        start_time,
        end_time,
        output_path,
        thumbnail_path,
        output_dir,
        stem,
        preset,
        aspect_ratio,
        add_captions,
        add_zoom,
        transcript,
        fallback_text,
    )

    return {
        "output_path": f"/outputs/{project_id}/{clip_filename}",
        "thumbnail_path": f"/outputs/{project_id}/{thumb_filename}",
        "srt_path": srt_path,
    }


async def generate_clip_files(
    source_path: str,
    candidates: List[Dict],
    project_id: str,
    preset: str = "podcast",
    aspect_ratio: str = "9:16",
    add_captions: bool = True,
    add_zoom: bool = True,
    transcript: Optional[Dict] = None,
    progress_callback: Optional[Callable[[int, int, str], None]] = None,
) -> List[Dict]:
    """Generate video clips from candidates using FFmpeg with per-clip progress callbacks."""
    output_dir = settings.output_path / project_id
    output_dir.mkdir(parents=True, exist_ok=True)

    results = []
    total = len(candidates)
    for idx, candidate in enumerate(candidates):
        clip_filename = f"clip_{idx + 1}.mp4"
        thumb_filename = f"thumb_{idx + 1}.jpg"
        if progress_callback:
            progress_callback(idx, total, f"Rendering clip {idx + 1} of {total}: {candidate.get('title', 'Clip')[:36]}...")
        try:
            rendered = await render_single_clip(
                source_path=source_path,
                project_id=project_id,
                clip_filename=clip_filename,
                thumb_filename=thumb_filename,
                start_time=candidate["start_time"],
                end_time=candidate["end_time"],
                preset=preset,
                aspect_ratio=aspect_ratio,
                add_captions=add_captions,
                add_zoom=add_zoom,
                transcript=transcript,
                fallback_text=candidate.get("transcript_excerpt", ""),
            )
            results.append({**candidate, **rendered})
            if progress_callback:
                progress_callback(idx + 1, total, f"Rendered {idx + 1} of {total} clips...")
        except FileNotFoundError:
            raise RuntimeError(
                "FFmpeg not found. Install FFmpeg:\n"
                "  Windows: winget install Gyan.FFmpeg  OR  choco install ffmpeg"
            )
        except Exception as e:
            print(f"Error generating clip {idx + 1}: {e}")
            continue

    return results
