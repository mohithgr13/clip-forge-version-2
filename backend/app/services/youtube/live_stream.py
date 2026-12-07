"""ClipForge AI - Live Stream & Rolling-Window Progressive Clipping Service.

Captures live streams (HLS .m3u8, YouTube Live, RTMP, or streaming URLs via yt-dlp/ffmpeg)
into continuous MPEG-TS micro-segments and processes sliding overlapping windows in real time
so highlights are transcribed, detected, rendered, and downloadable BEFORE the stream ends,
with overlapping boundary segments ensuring zero lost speech/action across cuts.
"""
from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from app.core.config import settings, ensure_system_tools_in_path
from app.services.analysis.interest_detector import analyze_transcript
from app.services.clipping.clip_generator import generate_clip_files
from app.services.transcription.whisper_service import _transcribe_sync, normalize_subtitle_language


_LIVE_STOP_FLAGS: Dict[str, asyncio.Event] = {}


def request_live_stop(project_id: str) -> bool:
    ev = _LIVE_STOP_FLAGS.get(project_id)
    if ev is not None:
        ev.set()
        return True
    return False


def is_live_url_candidate(url: str) -> bool:
    u = (url or "").strip().lower()
    if not u:
        return False
    return (
        ".m3u8" in u
        or u.startswith("rtmp://")
        or u.startswith("rtmps://")
        or u.startswith("srt://")
        or "/live/" in u
        or "twitch.tv/" in u
        or "kick.com/" in u
        or "live=1" in u
    )


async def _resolve_stream_input_url(url: str) -> str:
    """Resolve YouTube/Twitch/Kick page URLs to direct media manifest URL via yt-dlp -g when needed."""
    u = url.strip()
    lower = u.lower()
    if lower.endswith(".m3u8") or ".m3u8?" in lower or lower.startswith(("rtmp://", "rtmps://", "srt://")):
        return u
    # If local test media path is passed in tests
    if Path(u).exists():
        return u

    ensure_system_tools_in_path()
    cmd = ["yt-dlp", "--no-playlist", "-f", "best[height<=720]/best", "-g", u]
    if shutil.which("node"):
        cmd.extend(["--js-runtimes", "node", "--remote-components", "ejs:github"])
    if os_is_win := (__import__("sys").platform == "win32"):
        cmd.extend(["--compat-options", "no-certifi"])

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=25)
    lines = [l.strip() for l in out_b.decode("utf-8", errors="replace").splitlines() if l.strip()]
    if proc.returncode == 0 and lines:
        return lines[0]
    err = err_b.decode("utf-8", errors="replace")[:300]
    raise RuntimeError(f"Could not resolve live stream URL: {err or 'no stream URL returned'}")


def _assemble_ts_window(ts_files: List[Path], out_mp4: Path, out_wav: Path) -> Tuple[bool, float]:
    """Losslessly mux overlapping .ts segments into an MP4 window + 16kHz WAV for transcription."""
    if not ts_files:
        return False, 0.0
    concat_spec = "concat:" + "|".join(str(p.resolve()) for p in ts_files)
    r_mp4 = subprocess.run(
        [
            "ffmpeg", "-y", "-i", concat_spec,
            "-c", "copy", "-bsf:a", "aac_adtstoasc",
            "-movflags", "+faststart", str(out_mp4),
        ],
        capture_output=True, text=True, timeout=45,
    )
    if r_mp4.returncode != 0 or not out_mp4.exists() or out_mp4.stat().st_size < 4096:
        # Fallback re-mux without aac_adtstoasc if stream codec differs
        r_mp4 = subprocess.run(
            ["ffmpeg", "-y", "-i", concat_spec, "-c:v", "copy", "-c:a", "aac", str(out_mp4)],
            capture_output=True, text=True, timeout=45,
        )
        if r_mp4.returncode != 0 or not out_mp4.exists():
            return False, 0.0

    # Fast duration probe
    dur = 0.0
    try:
        pr = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(out_mp4)],
            capture_output=True, text=True, timeout=10,
        )
        if pr.returncode == 0 and pr.stdout.strip():
            dur = float(pr.stdout.strip())
    except Exception:
        dur = 0.0

    r_wav = subprocess.run(
        ["ffmpeg", "-y", "-i", str(out_mp4), "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", str(out_wav)],
        capture_output=True, text=True, timeout=30,
    )
    return (r_wav.returncode == 0 and out_wav.exists()), dur


async def process_live_stream_rolling(
    project_id: str,
    stream_url: str,
    config: Dict[str, Any],
    max_duration_seconds: int = 3600,
    on_window_clips: Optional[Callable[[List[Dict[str, Any]], Dict[str, Any]], Any]] = None,
    on_progress: Optional[Callable[[str, float], Any]] = None,
    simulate_realtime: bool = False,
) -> Dict[str, Any]:
    """
    Continuously ingest live stream into 10s MPEG-TS micro-segments and process
    sliding overlapping windows (e.g., 30s core + 10s boundary overlap) on the fly.
    Returns aggregated metrics & combined transcript/source MP4 when capture finishes.
    """
    ensure_system_tools_in_path()
    stop_event = asyncio.Event()
    _LIVE_STOP_FLAGS[project_id] = stop_event

    upload_dir = settings.upload_path / project_id
    seg_dir = upload_dir / "live_segments"
    win_dir = upload_dir / "live_windows"
    seg_dir.mkdir(parents=True, exist_ok=True)
    win_dir.mkdir(parents=True, exist_ok=True)

    t_ingest_total = 0.0
    t_transcribe_total = 0.0
    t_analysis_total = 0.0
    t_render_total = 0.0
    live_out_lang = "en"
    live_detected_lang = "en"
    first_clip_ready_ms: Optional[float] = None
    t_pipeline_start = time.perf_counter()

    seg_seconds = 10
    win_target_secs = max(20, int(getattr(settings, "LIVE_WINDOW_SECONDS", 35) or 35))
    overlap_secs = max(6, int(getattr(settings, "LIVE_OVERLAP_SECONDS", 6) or 6))
    segs_per_step = max(2, round(win_target_secs / seg_seconds))
    overlap_segs = max(1, round(max(12, overlap_secs) / seg_seconds))

    resolved_input = await _resolve_stream_input_url(stream_url)
    seg_pattern = str(seg_dir / "seg_%05d.ts")

    # Record incoming live stream into consecutive lossless MPEG-TS micro-segments
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
    if Path(resolved_input).exists() and simulate_realtime:
        cmd.append("-re")
    cmd.extend([
        "-i", resolved_input,
        "-t", str(max(15, int(max_duration_seconds))),
        "-c", "copy",
        "-f", "segment",
        "-segment_time", str(seg_seconds),
        "-reset_timestamps", "1",
        seg_pattern,
    ])

    ingest_t0 = time.perf_counter()
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    delivered_global_ranges: List[Tuple[float, float]] = []
    all_segments: List[Dict[str, Any]] = []
    all_clips: List[Dict[str, Any]] = []
    processed_cursor = 0
    window_index = 0
    clip_counter = 0
    max_clips = int(config.get("max_clips", 5) or 5)

    def _overlaps_delivered(g_start: float, g_end: float) -> bool:
        for ds, de in delivered_global_ranges:
            inter = min(g_end, de) - max(g_start, ds)
            if inter > 4.0:
                return True
        return False

    try:
        while True:
            if stop_event.is_set() and proc.returncode is None:
                try:
                    proc.terminate()
                except Exception:
                    pass

            ts_files = sorted(seg_dir.glob("seg_*.ts"))
            proc_done = proc.returncode is not None

            # Only touch completed segments (all except last while ffmpeg is still writing)
            stable_count = len(ts_files) if proc_done else max(0, len(ts_files) - 1)
            available_new = stable_count - processed_cursor

            should_flush = available_new >= segs_per_step or (proc_done and available_new >= 1)
            if should_flush and clip_counter < max_clips:
                # Include trailing overlap segment(s) from prior window so boundaries are never missed!
                start_seg_idx = max(0, processed_cursor - (overlap_segs if processed_cursor > 0 else 0))
                end_seg_idx = stable_count
                slice_files = ts_files[start_seg_idx:end_seg_idx]
                base_offset_sec = float(start_seg_idx * seg_seconds)

                win_mp4 = win_dir / f"win_{window_index:03d}.mp4"
                win_wav = win_dir / f"win_{window_index:03d}.wav"

                ok, win_dur = await asyncio.to_thread(_assemble_ts_window, slice_files, win_mp4, win_wav)
                window_index += 1
                processed_cursor = end_seg_idx

                if ok and win_dur >= 5.0:
                    if on_progress:
                        pct = min(90.0, 20.0 + (clip_counter / max(1, max_clips)) * 65.0)
                        cb = on_progress(f"Live window #{window_index}: transcribing & scanning highlights...", pct)
                        if asyncio.iscoroutine(cb):
                            await cb

                    t_tr0 = time.perf_counter()
                    req_sub_lang = normalize_subtitle_language(config.get("subtitle_language"))
                    tr = await asyncio.to_thread(_transcribe_sync, str(win_wav), None, req_sub_lang)
                    t_transcribe_total += (time.perf_counter() - t_tr0) * 1000.0
                    live_out_lang = tr.get("language") or live_out_lang
                    live_detected_lang = tr.get("detected_language") or live_detected_lang

                    # Record global-offset transcript segments cleanly (shifting word timings too)
                    for s in tr.get("segments", []):
                        gs = round(float(s["start"]) + base_offset_sec, 3)
                        ge = round(float(s["end"]) + base_offset_sec, 3)
                        if not all_segments or gs >= all_segments[-1]["end"] - 0.15:
                            shifted_words = [
                                {
                                    **wd,
                                    "start": round(float(wd["start"]) + base_offset_sec, 3),
                                    "end": round(float(wd["end"]) + base_offset_sec, 3),
                                }
                                for wd in (s.get("words") or [])
                            ]
                            all_segments.append({**s, "start": gs, "end": ge, "words": shifted_words})

                    t_an0 = time.perf_counter()
                    eff_min = min(int(config.get("min_duration", 15)), max(5, int(win_dur * 0.5)))
                    eff_max = min(int(config.get("max_duration", 60)), max(eff_min + 2, int(win_dur)))
                    cands = await analyze_transcript(
                        transcript=tr,
                        duration=win_dur,
                        min_duration=eff_min,
                        max_duration=eff_max,
                        max_clips=max(1, min(2, max_clips - clip_counter)) + 2,
                        categories=config.get("categories"),
                        audio_path=str(win_wav),
                        video_path=str(win_mp4),
                        pre_roll=config.get("pre_roll_seconds", 0.2),
                        post_roll=config.get("post_roll_seconds", 0.35),
                    )
                    t_analysis_total += (time.perf_counter() - t_an0) * 1000.0

                    # Filter out clips overlapping with already delivered boundary picks
                    fresh_cands = []
                    for c in cands:
                        # Keep a look-ahead at the live edge. The next overlap can
                        # then supply the rest of an answer or reaction.
                        if not proc_done and c["end_time"] > win_dur - 2.5:
                            continue
                        if start_seg_idx > 0 and c["start_time"] < 0.35:
                            continue
                        gs = float(c["start_time"]) + base_offset_sec
                        ge = float(c["end_time"]) + base_offset_sec
                        if not _overlaps_delivered(gs, ge):
                            c["global_start_time"] = round(gs, 2)
                            c["global_end_time"] = round(ge, 2)
                            fresh_cands.append(c)

                    fresh_cands = fresh_cands[:min(2, max_clips - clip_counter)]
                    if fresh_cands:
                        t_ren0 = time.perf_counter()
                        rendered = await generate_clip_files(
                            source_path=str(win_mp4),
                            candidates=fresh_cands,
                            project_id=project_id,
                            preset=config.get("preset", "podcast"),
                            aspect_ratio=config.get("aspect_ratio", "9:16"),
                            caption_template=config.get("caption_template", "karaoke"),
                            subtitle_font_size=int(config.get("subtitle_font_size", 44)),
                            subtitle_font=str(config.get("subtitle_font", "auto")),
                            subtitle_text_color=config.get("subtitle_text_color"),
                            subtitle_highlight_color=config.get("subtitle_highlight_color"),
                            subtitle_bg_color=config.get("subtitle_bg_color"),
                            subtitle_outline=str(config.get("subtitle_outline") or "auto"),
                            subtitle_position=str(config.get("subtitle_position") or "bottom"),
                            subtitle_animation=str(config.get("subtitle_animation") or "auto"),
                            subtitle_word_highlight=bool(config.get("subtitle_word_highlight", True)),
                            add_captions=config.get("add_captions", True),
                            add_zoom=config.get("add_zoom", True),
                            remove_silence=config.get("remove_silence", False),
                            normalize_audio=config.get("normalize_audio", True),
                            max_resolution=config.get("max_resolution", "720p"),
                            watermark=bool(config.get("watermark", False)),
                            transcript=tr,
                            start_index=clip_counter,
                            export_preset=config.get("export_preset", "custom"),
                            background_music=config.get("background_music", False),
                        )
                        t_render_total += (time.perf_counter() - t_ren0) * 1000.0

                        for rc in rendered:
                            clip_counter += 1
                            g_st = float(rc.pop("global_start_time", rc["start_time"] + base_offset_sec))
                            g_en = float(rc.pop("global_end_time", rc["end_time"] + base_offset_sec))
                            delivered_global_ranges.append((g_st, g_en))
                            rc["start_time"] = g_st
                            rc["end_time"] = g_en
                            rc["window_source_path"] = str(win_mp4)
                            all_clips.append(rc)
                            if first_clip_ready_ms is None:
                                first_clip_ready_ms = round((time.perf_counter() - t_pipeline_start) * 1000.0, 1)

                        if rendered and on_window_clips is not None:
                            cb = on_window_clips(rendered, {"first_clip_ready_ms": first_clip_ready_ms})
                            if asyncio.iscoroutine(cb):
                                await cb

            if proc_done and processed_cursor >= stable_count:
                break
            if clip_counter >= max_clips and proc.returncode is None:
                try:
                    proc.terminate()
                except Exception:
                    pass
                break

            await asyncio.sleep(1.0)

        try:
            await asyncio.wait_for(proc.wait(), timeout=5)
        except Exception:
            pass

        t_ingest_total = round((time.perf_counter() - ingest_t0) * 1000.0, 1)

        # Assemble final archival source.mp4 from captured segments for subsequent editor trims/re-exports
        final_ts = sorted(seg_dir.glob("seg_*.ts"))
        master_mp4 = upload_dir / "source.mp4"
        master_wav = upload_dir / "audio.wav"
        total_dur = 0.0
        if final_ts:
            ok_master, total_dur = await asyncio.to_thread(_assemble_ts_window, final_ts, master_mp4, master_wav)
            if not ok_master and win_dir.exists():
                first_w = next(iter(sorted(win_dir.glob("win_*.mp4"))), None)
                if first_w:
                    shutil.copy2(first_w, master_mp4)

        return {
            "filepath": str(master_mp4) if master_mp4.exists() else None,
            "duration": round(total_dur, 2),
            "clips": all_clips,
            "transcript": {
                "language": live_out_lang,
                "detected_language": live_detected_lang,
                "segments": all_segments,
                "full_text": " ".join(s.get("text", "") for s in all_segments),
            },
            "timings": {
                "ingestion_ms": t_ingest_total,
                "transcription_ms": round(t_transcribe_total, 1),
                "analysis_ms": round(t_analysis_total, 1),
                "render_ms": round(t_render_total, 1),
                "first_clip_ready_ms": first_clip_ready_ms or 0.0,
            },
        }
    finally:
        _LIVE_STOP_FLAGS.pop(project_id, None)
        if proc.returncode is None:
            try:
                proc.kill()
            except Exception:
                pass
