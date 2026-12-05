"""ClipForge AI - Clips API Routes with Priority Queue, Progressive Delivery & Telemetry"""
import asyncio
import shutil
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from app.schemas.schemas import (
    ClipGenerateRequest, ClipResponse, ClipListResponse,
    ClipUpdateRequest, ProcessingStatus, ClipCategory,
    EditingPreset, AspectRatio, CaptionTemplate
)
from app.core.config import settings
from app.core.plans import get_plan_limits
from app.core.database import (
    upsert_user, upsert_video, upsert_clip,
    delete_clip_record, delete_project_clips,
    record_credit_transaction, record_pipeline_metric,
)
from app.api.auth import get_current_user, get_initial_stores, get_users_db
from app.api.videos import get_videos_db
from app.tasks.queue_manager import PRIORITY_LIVE, PRIORITY_VOD, job_queue

router = APIRouter()

# Hybrid persistent clips store
_, _clips_db = get_initial_stores()

ACTIVE_STATUSES = {
    ProcessingStatus.DOWNLOADING,
    ProcessingStatus.EXTRACTING_AUDIO,
    ProcessingStatus.TRANSCRIBING,
    ProcessingStatus.ANALYZING,
    ProcessingStatus.GENERATING_CLIPS,
    ProcessingStatus.RENDERING,
    "downloading", "extracting_audio", "transcribing",
    "analyzing", "generating_clips", "rendering",
}


def _verify_project_access(project_id: str, user: dict) -> dict:
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")
    return video


def _verify_clip_access(clip_id: str, user: dict) -> tuple[dict, Optional[dict]]:
    clip = _clips_db.get(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    videos = get_videos_db()
    video = videos.get(clip["project_id"])
    owner_id = clip.get("user_id") or (video.get("user_id") if video else "")
    if owner_id and owner_id != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")
    return clip, video


async def queue_clip_generation(
    project_id: str,
    req: ClipGenerateRequest,
    background_tasks: BackgroundTasks,
    force: bool,
    user: dict,
) -> dict:
    """Shared idempotent generation entrypoint with plan limit & credit enforcement."""
    video = _verify_project_access(project_id, user)

    status_val = getattr(video.get("status"), "value", video.get("status"))
    if status_val in ACTIVE_STATUSES:
        return {
            "project_id": project_id,
            "status": video["status"],
            "message": "Processing is already in progress.",
        }
    if status_val == ProcessingStatus.COMPLETED.value and not force:
        return {
            "project_id": project_id,
            "status": video["status"],
            "message": "Clips already generated.",
        }

    limits = get_plan_limits(user.get("plan", "free"))
    max_allowed_clips = int(limits.get("clips_per_video", 5))
    config = req.model_dump()
    config["project_id"] = project_id
    config["max_clips"] = min(max(1, int(config.get("max_clips", 5))), max_allowed_clips)
    config["max_resolution"] = limits.get("max_resolution", "720p")
    config["watermark"] = bool(limits.get("watermark", True))

    if int(video.get("credit_charged", 0)) == 0:
        if int(user.get("credits", 0)) < 1:
            raise HTTPException(
                status_code=402,
                detail="Insufficient credits. Upgrade your plan on /pricing to generate clips.",
            )
        user["credits"] = int(user["credits"]) - 1
        video["credit_charged"] = 1
        upsert_user(user)
        record_credit_transaction(user["id"], -1, user["credits"], "AI clip generation", project_id)

    video["status"] = ProcessingStatus.EXTRACTING_AUDIO
    video["progress"] = 12
    video["current_step"] = (
        "Live stream prioritized in queue..."
        if video.get("is_live")
        else "Queued for fast parallel AI processing..."
    )
    video["clips_ready"] = 0
    video["first_clip_ready_ms"] = None
    video["message"] = ""
    upsert_video(video)

    is_live = bool(video.get("is_live") or video.get("source_type") == "live")
    job_type = "live" if is_live else "vod"
    priority = PRIORITY_LIVE if is_live else PRIORITY_VOD

    await job_queue.enqueue(
        project_id=project_id,
        job_type=job_type,
        handler_or_payload={"config": config, "user_id": user["id"]},
        priority=priority,
        max_retries=1 if is_live else 2,
    )

    return {
        "project_id": project_id,
        "status": ProcessingStatus.EXTRACTING_AUDIO,
        "message": "AI analysis queued. First finished clips will stream as soon as ready.",
        "credits_remaining": user["credits"],
    }


async def _run_queued_pipeline(run_ctx: Dict[str, Any]) -> None:
    """SmartJobQueue worker entrypoint executing VOD or Live clipping with metrics."""
    project_id = run_ctx["project_id"]
    payload = run_ctx.get("payload") or {}
    config = payload.get("config") or {"project_id": project_id}
    user_id = payload.get("user_id")
    users_db = get_users_db()
    user = next((u for u in users_db.values() if u.get("id") == user_id), None)
    if user is None:
        videos = get_videos_db()
        v = videos.get(project_id)
        if not v:
            return
        user = {"id": v.get("user_id", ""), "credits": 0, "plan": "free"}
    await process_video_pipeline(
        project_id=project_id,
        config=config,
        user=user,
        queue_wait_ms=float(run_ctx.get("queue_wait_ms") or 0.0),
    )


job_queue.register_handler("vod", _run_queued_pipeline)
job_queue.register_handler("live", _run_queued_pipeline)


@router.post("/generate")
async def generate_clips(
    data: ClipGenerateRequest,
    background_tasks: BackgroundTasks,
    force: bool = False,
    user: dict = Depends(get_current_user),
):
    """Start AI clip generation for a project (idempotent unless force=True)."""
    return await queue_clip_generation(
        project_id=data.project_id,
        req=data,
        background_tasks=background_tasks,
        force=force,
        user=user,
    )


def _commit_clip_record(
    project_id: str,
    user: dict,
    clip_data: dict,
    config: dict,
    video: dict,
    t_pipeline_start: float,
) -> float:
    """Persist one finished clip immediately (progressive delivery) and return commit duration in ms."""
    t_up0 = time.perf_counter()
    clip_id = str(uuid.uuid4())
    clip_record = {
        "id": clip_id,
        "project_id": project_id,
        "user_id": user["id"],
        "title": clip_data["title"],
        "description": clip_data.get("description", ""),
        "category": clip_data.get("category", ClipCategory.INFORMATIVE),
        "start_time": clip_data["start_time"],
        "end_time": clip_data["end_time"],
        "duration": round(clip_data["end_time"] - clip_data["start_time"], 2),
        "engagement_score": clip_data.get("engagement_score", 60),
        "hook_strength": clip_data.get("hook_strength", 0.0),
        "emotional_intensity": clip_data.get("emotional_intensity", 0.0),
        "curiosity": clip_data.get("curiosity", 0.0),
        "story_completeness": clip_data.get("story_completeness", 0.0),
        "visual_engagement": clip_data.get("visual_engagement", 0.0),
        "shareability": clip_data.get("shareability", 0.0),
        "surprise_factor": clip_data.get("surprise_factor", 0.0),
        "information_value": clip_data.get("information_value", 0.0),
        "reasoning": clip_data.get("reasoning", ""),
        "quality_report": clip_data.get("quality_report"),
        "preset": config.get("preset", EditingPreset.PODCAST),
        "aspect_ratio": config.get("aspect_ratio", AspectRatio.VERTICAL),
        "caption_template": config.get("caption_template", CaptionTemplate.KARAOKE),
        "subtitle_font_size": int(config.get("subtitle_font_size", 44)),
        "subtitle_font": str(config.get("subtitle_font", "auto")),
        "subtitle_text_color": (str(config["subtitle_text_color"]).strip() or None) if config.get("subtitle_text_color") else None,
        "subtitle_highlight_color": (str(config["subtitle_highlight_color"]).strip() or None) if config.get("subtitle_highlight_color") else None,
        "subtitle_bg_color": (str(config["subtitle_bg_color"]).strip() or None) if config.get("subtitle_bg_color") else None,
        "subtitle_outline": str(config.get("subtitle_outline") or "auto"),
        "subtitle_position": str(config.get("subtitle_position") or "bottom"),
        "subtitle_animation": str(config.get("subtitle_animation") or "auto"),
        "subtitle_word_highlight": bool(config.get("subtitle_word_highlight", True)),
        "subtitle_language": str((video.get("transcript") or {}).get("language") or config.get("subtitle_language") or "en"),
        "has_captions": config.get("add_captions", True),
        "add_zoom": config.get("add_zoom", True),
        "remove_silence": config.get("remove_silence", False),
        "normalize_audio": config.get("normalize_audio", True),
        "speaker_x_norm": clip_data.get("speaker_x_norm", 0.5),
        "crop_y_norm": clip_data.get("crop_y_norm", 0.38),
        "crop_zoom": clip_data.get("crop_zoom", 1.0),
        "crop_mode": clip_data.get("crop_mode", "auto"),
        "crop_keyframes": clip_data.get("crop_keyframes"),
        "transcript_excerpt": clip_data.get("transcript_excerpt", ""),
        "video_url": clip_data.get("output_path", ""),
        "thumbnail_url": clip_data.get("thumbnail_path", ""),
        "status": ProcessingStatus.COMPLETED,
        "created_at": datetime.now(),
    }
    _clips_db[clip_id] = clip_record
    upsert_clip(clip_record)

    ready_cnt = sum(1 for c in _clips_db.values() if c.get("project_id") == project_id)
    video["clips_ready"] = ready_cnt
    video["clips_count"] = ready_cnt
    if not video.get("first_clip_ready_ms"):
        video["first_clip_ready_ms"] = round((time.perf_counter() - t_pipeline_start) * 1000.0, 1)
    upsert_video(video)
    return (time.perf_counter() - t_up0) * 1000.0


async def process_video_pipeline(
    project_id: str,
    config: dict,
    user: dict,
    queue_wait_ms: float = 0.0,
):
    """High-speed progressive video & live-stream processing pipeline with stage telemetry."""
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        return

    from app.services.rendering import capture_resource_snapshot, detect_hardware_profile

    t_pipeline_start = time.perf_counter()
    ingestion_ms = float(video.get("ingestion_ms") or 0.0)
    audio_extract_ms = 0.0
    transcription_ms = 0.0
    analysis_ms = 0.0
    render_ms = 0.0
    upload_ms = 0.0
    encoder_used = "libx264"
    hw_prof = detect_hardware_profile()
    worker_count = int(hw_prof.get("render_workers", 2))
    is_live = bool(video.get("is_live") or video.get("source_type") == "live")

    try:
        # Clear any old clips from previous attempts on this project up front
        for cid in [c_id for c_id, c in _clips_db.items() if c["project_id"] == project_id]:
            del _clips_db[cid]
        delete_project_clips(project_id)
        video["clips_ready"] = 0
        video["clips_count"] = 0
        video["first_clip_ready_ms"] = None

        # ── BRANCH A: REAL-TIME LIVE STREAM ROLLING-WINDOW CLIPPING ──
        if is_live and video.get("youtube_url"):
            from app.services.youtube.live_stream import process_live_stream_rolling

            video["status"] = ProcessingStatus.DOWNLOADING
            video["progress"] = 15
            video["current_step"] = "Capturing live stream in overlapping rolling windows..."
            upsert_video(video)

            async def _on_live_window_clips(batch_clips: List[Dict[str, Any]], meta: dict):
                nonlocal upload_ms, encoder_used
                for rc in batch_clips:
                    if rc.get("encoder_used"):
                        encoder_used = rc["encoder_used"]
                    upload_ms += _commit_clip_record(project_id, user, rc, config, video, t_pipeline_start)
                if meta.get("first_clip_ready_ms") and not video.get("first_clip_ready_ms"):
                    video["first_clip_ready_ms"] = float(meta["first_clip_ready_ms"])

            async def _on_live_progress(step_msg: str, pct: float):
                video["status"] = ProcessingStatus.GENERATING_CLIPS
                video["progress"] = round(pct, 1)
                video["current_step"] = step_msg

            live_res = await process_live_stream_rolling(
                project_id=project_id,
                stream_url=video["youtube_url"],
                config=config,
                max_duration_seconds=int(video.get("max_duration_minutes") or 60) * 60,
                on_window_clips=_on_live_window_clips,
                on_progress=_on_live_progress,
            )
            if live_res.get("filepath"):
                video["filepath"] = live_res["filepath"]
                video["filename"] = Path(live_res["filepath"]).name
            if live_res.get("duration"):
                video["duration"] = live_res["duration"]
            if live_res.get("transcript") and live_res["transcript"].get("segments"):
                video["transcript"] = live_res["transcript"]

            live_timings = live_res.get("timings") or {}
            ingestion_ms = float(live_timings.get("ingestion_ms") or 0.0)
            transcription_ms = float(live_timings.get("transcription_ms") or 0.0)
            analysis_ms = float(live_timings.get("analysis_ms") or 0.0)
            render_ms = float(live_timings.get("render_ms") or 0.0)
            clips = live_res.get("clips") or []
            if not clips:
                raise RuntimeError("No live highlights detected before stream ended.")
        else:
            # ── BRANCH B: FAST PROGRESSIVE VOD / UPLOAD PIPELINE ──
            filepath = video.get("filepath")
            if not filepath and video.get("source_type") == "youtube" and video.get("youtube_url"):
                video["status"] = ProcessingStatus.DOWNLOADING
                video["progress"] = 5
                video["current_step"] = "Downloading YouTube video..."
                upsert_video(video)

                def _on_dl_progress(pct: float, step_text: str):
                    video["progress"] = pct
                    video["current_step"] = step_text

                t_dl0 = time.perf_counter()
                from app.services.youtube.downloader import download_youtube_video
                from app.services.transcription.whisper_service import normalize_subtitle_language
                req_dl_lang = normalize_subtitle_language(config.get("subtitle_language"))
                dl = await download_youtube_video(
                    url=video["youtube_url"],
                    project_id=project_id,
                    progress_callback=_on_dl_progress,
                    subtitle_language=req_dl_lang,
                )
                ingestion_ms += (time.perf_counter() - t_dl0) * 1000.0
                filepath = dl["filepath"]
                video["filepath"] = filepath
                video["filename"] = Path(filepath).name if filepath else "source.mp4"
                video["subtitle_file"] = dl.get("subtitle_file")
                video["duration"] = dl["duration"]
                video["resolution"] = dl["resolution"]
                upsert_video(video)

            if not filepath:
                raise RuntimeError("No video file found for this project.")

            from app.services.transcription import extract_audio, parse_subtitle_file
            from app.services.transcription.subtitle_parser import is_english_transcript
            from app.services.transcription.whisper_service import (
                detect_audio_language_from_file,
                normalize_subtitle_language,
                transcribe_audio_progressive,
            )
            from app.services.analysis.interest_detector import analyze_transcript
            from app.services.clipping.clip_generator import generate_clip_files

            req_sub_lang = normalize_subtitle_language(config.get("subtitle_language"))

            def _is_valid_for_lang(tr_obj: Optional[dict], target_l: str, require_audio_meta: bool = True) -> bool:
                if not tr_obj or not tr_obj.get("segments"):
                    return False
                if require_audio_meta and not tr_obj.get("detected_languages") and not tr_obj.get("detected_language"):
                    return False
                t_lang = normalize_subtitle_language(tr_obj.get("language"))
                if target_l == "en":
                    return is_english_transcript(tr_obj)
                if target_l == "original":
                    det = tr_obj.get("detected_language")
                    return bool(det and t_lang == det and tr_obj.get("language") == det)
                return t_lang == target_l and not tr_obj.get("translation_fallback")

            transcript = None
            by_lang_cache = video.setdefault("transcripts_by_lang", {})
            existing_transcript = by_lang_cache.get(req_sub_lang) or video.get("transcript")
            if _is_valid_for_lang(existing_transcript, req_sub_lang, require_audio_meta=True):
                transcript = existing_transcript
                video["transcript"] = transcript
                video["detected_language"] = transcript.get("detected_language") or video.get("detected_language")
                video["status"] = ProcessingStatus.TRANSCRIBING
                video["progress"] = 52
                video["current_step"] = f"Reusing cached transcript ({transcript.get('language', 'en')})..."

            audio_path_candidate = settings.upload_path / project_id / "audio.wav"
            audio_path = str(audio_path_candidate) if audio_path_candidate.exists() else None
            if transcript is None and not audio_path:
                video["status"] = ProcessingStatus.EXTRACTING_AUDIO
                video["progress"] = 16
                video["current_step"] = "Extracting audio to detect original spoken language..."
                upsert_video(video)

                t_ex0 = time.perf_counter()
                audio_path = await extract_audio(filepath, project_id)
                audio_extract_ms += (time.perf_counter() - t_ex0) * 1000.0

            # Always analyze actual audio track for spoken language instead of trusting title/YouTube auto-tags
            detected_audio_lang = video.get("detected_language")
            if audio_path and not detected_audio_lang:
                detected_audio_lang, _ = await asyncio.to_thread(detect_audio_language_from_file, audio_path)
                video["detected_language"] = detected_audio_lang

            # Reuse YouTube manual captions ONLY if actual spoken audio matches English ('en')
            if (
                transcript is None
                and video.get("subtitle_file")
                and req_sub_lang == "en"
                and (detected_audio_lang or "en") == "en"
            ):
                t_sub0 = time.perf_counter()
                parsed_subs = parse_subtitle_file(video["subtitle_file"])
                if _is_valid_for_lang(parsed_subs, "en", require_audio_meta=False):
                    parsed_subs["detected_language"] = "en"
                    parsed_subs["detected_languages"] = ["en"]
                    transcript = parsed_subs
                    by_lang_cache[req_sub_lang] = transcript
                    video["transcript"] = transcript
                    transcription_ms += (time.perf_counter() - t_sub0) * 1000.0
                    video["status"] = ProcessingStatus.TRANSCRIBING
                    video["progress"] = 52
                    video["current_step"] = f"Loaded verified English captions ({len(parsed_subs['segments'])} segments)!"

            delivered_ranges: List[Tuple[float, float]] = []
            delivered_clips: List[Dict[str, Any]] = []
            max_clips = int(config.get("max_clips", 5) or 5)
            video_dur_sec = float(video.get("duration") or 0.0)

            common_render_cfg = dict(
                preset=config.get("preset", "podcast"),
                aspect_ratio=config.get("aspect_ratio", "9:16"),
                caption_template=config.get("caption_template", "karaoke"),
                subtitle_font_size=int(config.get("subtitle_font_size", 44)),
                subtitle_font=str(config.get("subtitle_font", "auto")),
                subtitle_text_color=(str(config["subtitle_text_color"]).strip() or None) if config.get("subtitle_text_color") else None,
                subtitle_highlight_color=(str(config["subtitle_highlight_color"]).strip() or None) if config.get("subtitle_highlight_color") else None,
                subtitle_bg_color=(str(config["subtitle_bg_color"]).strip() or None) if config.get("subtitle_bg_color") else None,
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
            )

            def _overlaps_existing(c: dict) -> bool:
                cs, ce = float(c["start_time"]), float(c["end_time"])
                return any(min(ce, de) - max(cs, ds) > 3.0 for ds, de in delivered_ranges)

            async def _on_clip_delivered(clip_item: Dict[str, Any]) -> None:
                nonlocal upload_ms, encoder_used
                if clip_item.get("encoder_used"):
                    encoder_used = clip_item["encoder_used"]
                upload_ms += _commit_clip_record(project_id, user, clip_item, config, video, t_pipeline_start)
                delivered_clips.append(clip_item)

            if transcript is None:
                if not audio_path:
                    video["status"] = ProcessingStatus.EXTRACTING_AUDIO
                    video["progress"] = 16
                    video["current_step"] = "Extracting audio with FFmpeg..."
                    upsert_video(video)

                    t_ex0 = time.perf_counter()
                    audio_path = await extract_audio(filepath, project_id)
                    audio_extract_ms += (time.perf_counter() - t_ex0) * 1000.0

                video["status"] = ProcessingStatus.TRANSCRIBING
                video["progress"] = 22
                video["current_step"] = "Scanning audio peaks & starting wave transcription..."
                upsert_video(video)

                last_progress_persist = time.monotonic()
                wave_cb_elapsed_ms = 0.0

                def _on_whisper_progress(frac: float, cur_sec: float, tot_sec: float, seg_count: int):
                    nonlocal last_progress_persist
                    clip_frac = len(delivered_clips) / max(1, max_clips)
                    wave_prog = min(92.0, round(22.0 + clip_frac * 55.0 + frac * 15.0, 1))
                    video["progress"] = max(float(video.get("progress") or 0.0), wave_prog)
                    if delivered_clips:
                        video["current_step"] = (
                            f"{len(delivered_clips)}/{max_clips} clips ready · scanning audio ({seg_count} segments)..."
                        )
                    else:
                        video["current_step"] = (
                            f"Transcribing wave chunks ({int(cur_sec)}s / {int(tot_sec)}s • {seg_count} segments)..."
                        )
                    now_m = time.monotonic()
                    if now_m - last_progress_persist >= 3.0:
                        last_progress_persist = now_m
                        upsert_video(video)

                async def _on_wave_ready(partial_tr: Dict[str, Any], wave_idx: int, total_waves: int) -> bool:
                    nonlocal analysis_ms, render_ms, wave_cb_elapsed_ms
                    t_w0 = time.perf_counter()
                    remaining = max(0, max_clips - len(delivered_clips))
                    if remaining <= 0:
                        wave_cb_elapsed_ms += (time.perf_counter() - t_w0) * 1000.0
                        return True

                    t_a0 = time.perf_counter()
                    pool_n = max_clips + len(delivered_ranges) + 2
                    wave_cands = await analyze_transcript(
                        transcript=partial_tr,
                        duration=video_dur_sec,
                        min_duration=config.get("min_duration", 15),
                        max_duration=config.get("max_duration", 60),
                        max_clips=pool_n,
                        categories=config.get("categories"),
                        audio_path=audio_path,
                        video_path=filepath,
                    )
                    analysis_ms += (time.perf_counter() - t_a0) * 1000.0

                    fresh = [c for c in wave_cands if not _overlaps_existing(c)]
                    # On Wave 1-2 keep slot headroom for later timeline strata; by Wave 3+ fill remaining slots!
                    target_strata_waves = min(total_waves, 3) if video_dur_sec > 300.0 else total_waves
                    if wave_idx >= target_strata_waves:
                        batch_cands = fresh[:remaining]
                    else:
                        per_wave_cap = max(1, min(remaining, 2))
                        batch_cands = fresh[:per_wave_cap]

                    if batch_cands:
                        video["status"] = ProcessingStatus.GENERATING_CLIPS
                        video["current_step"] = (
                            f"Wave {wave_idx}: rendering {len(batch_cands)} clip(s) on {hw_prof.get('selected_encoder', 'cpu')}..."
                        )
                        upsert_video(video)

                        t_r0 = time.perf_counter()
                        await generate_clip_files(
                            source_path=filepath,
                            candidates=batch_cands,
                            project_id=project_id,
                            transcript=partial_tr,
                            on_clip_ready=_on_clip_delivered,
                            start_index=len(delivered_clips),
                            **common_render_cfg,
                        )
                        render_ms += (time.perf_counter() - t_r0) * 1000.0

                        for sc in delivered_clips:
                            rng = (float(sc["start_time"]), float(sc["end_time"]))
                            if rng not in delivered_ranges:
                                delivered_ranges.append(rng)

                        video["progress"] = min(94.0, round(25.0 + (len(delivered_clips) / max(1, max_clips)) * 68.0, 1))
                        video["status"] = ProcessingStatus.TRANSCRIBING
                        video["current_step"] = (
                            f"{len(delivered_clips)}/{max_clips} clips delivered · continuing wave scan..."
                        )
                        upsert_video(video)

                    wave_cb_elapsed_ms += (time.perf_counter() - t_w0) * 1000.0
                    # For long videos (>5m), once diverse strata waves completed AND all requested clips are ready, finish cleanly!
                    if video_dur_sec > 300.0 and len(delivered_clips) >= max_clips and wave_idx >= target_strata_waves:
                        return True
                    return False

                t_tr0 = time.perf_counter()
                transcript = await transcribe_audio_progressive(
                    audio_path,
                    progress_callback=_on_whisper_progress,
                    on_wave_ready=_on_wave_ready,
                    max_clips=max_clips,
                    target_language=req_sub_lang,
                )
                transcription_ms += max(0.0, (time.perf_counter() - t_tr0) * 1000.0 - wave_cb_elapsed_ms)
                video["transcript"] = transcript
                video["detected_language"] = transcript.get("detected_language") or transcript.get("language")
                video.setdefault("transcripts_by_lang", {})[req_sub_lang] = transcript
                if transcript.get("language"):
                    video["transcripts_by_lang"][transcript["language"]] = transcript

            remaining_slots = max(0, max_clips - len(delivered_clips))
            if remaining_slots > 0:
                video["status"] = ProcessingStatus.ANALYZING
                video["progress"] = max(float(video.get("progress") or 0.0), 65.0)
                video["current_step"] = "AI analyzing context, narrative arcs & engagement..."
                upsert_video(video)

                t_an0 = time.perf_counter()
                pool_size = max_clips + len(delivered_ranges) + 2
                raw_candidates = await analyze_transcript(
                    transcript=transcript,
                    duration=video_dur_sec,
                    min_duration=config.get("min_duration", 15),
                    max_duration=config.get("max_duration", 60),
                    max_clips=pool_size,
                    categories=config.get("categories"),
                    audio_path=audio_path,
                    video_path=filepath,
                )
                analysis_ms += (time.perf_counter() - t_an0) * 1000.0

                candidates = [c for c in raw_candidates if not _overlaps_existing(c)][:remaining_slots]

                if candidates:
                    video["status"] = ProcessingStatus.GENERATING_CLIPS
                    video["progress"] = max(float(video.get("progress") or 0.0), 75.0)
                    video["current_step"] = f"Rendering remaining {len(candidates)} clip(s) concurrently ({hw_prof.get('selected_encoder', 'cpu')})..."
                    upsert_video(video)

                    def _on_render_progress(done_idx: int, total_cnt: int, step_text: str):
                        frac = done_idx / max(1, total_cnt)
                        video["progress"] = max(float(video.get("progress") or 0.0), round(75.0 + frac * 22.0, 1))
                        video["current_step"] = step_text

                    t_ren0 = time.perf_counter()
                    await generate_clip_files(
                        source_path=filepath,
                        candidates=candidates,
                        project_id=project_id,
                        transcript=transcript,
                        progress_callback=_on_render_progress,
                        on_clip_ready=_on_clip_delivered,
                        start_index=len(delivered_clips),
                        **common_render_cfg,
                    )
                    render_ms += (time.perf_counter() - t_ren0) * 1000.0

            clips = delivered_clips
            if not clips:
                raise RuntimeError("No clips could be rendered or verified from this video.")

        delete_src_cfg = config.get("delete_source_after_clipping")
        delete_source = (
            bool(delete_src_cfg)
            if delete_src_cfg is not None
            else bool(getattr(settings, "DELETE_SOURCE_AFTER_CLIPPING", False))
        )
        source_deleted = False
        if delete_source:
            shutil.rmtree(settings.upload_path / project_id, ignore_errors=True)
            video["filepath"] = None
            video["subtitle_file"] = None
            source_deleted = True

        total_ms = round((time.perf_counter() - t_pipeline_start) * 1000.0, 1)
        res_snap = await asyncio.to_thread(capture_resource_snapshot, True)
        perf_summary = {
            "encoder_used": encoder_used,
            "worker_count": worker_count,
            "queue_wait_ms": round(queue_wait_ms, 1),
            "ingestion_ms": round(ingestion_ms, 1),
            "audio_extract_ms": round(audio_extract_ms, 1),
            "transcription_ms": round(transcription_ms, 1),
            "analysis_ms": round(analysis_ms, 1),
            "render_ms": round(render_ms, 1),
            "upload_ms": round(upload_ms, 1),
            "first_clip_ready_ms": float(video.get("first_clip_ready_ms") or total_ms),
            "total_ms": total_ms,
            **res_snap,
        }
        video["perf_summary"] = perf_summary
        video["status"] = ProcessingStatus.COMPLETED
        video["progress"] = 100
        video["current_step"] = "Complete!"
        video["clips_count"] = len(clips)
        video["clips_ready"] = len(clips)
        video["updated_at"] = datetime.now()
        video["message"] = (
            f"Generated {len(clips)} quality-checked clip(s) in {total_ms / 1000.0:.1f}s "
            f"(first clip in {perf_summary['first_clip_ready_ms'] / 1000.0:.1f}s via {encoder_used})."
            + (" Source files cleaned up after clipping." if source_deleted else "")
        )
        upsert_video(video)

        record_pipeline_metric({
            "project_id": project_id,
            "user_id": user.get("id", ""),
            "job_type": "live" if is_live else "vod",
            "source_duration_sec": float(video.get("duration") or 0.0),
            "clips_generated": len(clips),
            "status": "completed",
            **perf_summary,
        })

        if user.get("id") and user.get("email"):
            user["videos_processed"] = user.get("videos_processed", 0) + 1
            user["clips_generated"] = user.get("clips_generated", 0) + len(clips)
            upsert_user(user)

    except Exception as e:
        total_ms = round((time.perf_counter() - t_pipeline_start) * 1000.0, 1)
        res_snap = capture_resource_snapshot(include_gpu=False)
        record_pipeline_metric({
            "project_id": project_id,
            "user_id": user.get("id", ""),
            "job_type": "live" if is_live else "vod",
            "source_duration_sec": float(video.get("duration") or 0.0),
            "clips_generated": int(video.get("clips_ready") or 0),
            "encoder_used": encoder_used,
            "worker_count": worker_count,
            "queue_wait_ms": round(queue_wait_ms, 1),
            "ingestion_ms": round(ingestion_ms, 1),
            "audio_extract_ms": round(audio_extract_ms, 1),
            "transcription_ms": round(transcription_ms, 1),
            "analysis_ms": round(analysis_ms, 1),
            "render_ms": round(render_ms, 1),
            "upload_ms": round(upload_ms, 1),
            "first_clip_ready_ms": float(video.get("first_clip_ready_ms") or 0.0),
            "total_ms": total_ms,
            "status": "failed",
            **res_snap,
        })

        video["status"] = ProcessingStatus.FAILED
        video["progress"] = 0
        video["current_step"] = "Failed"
        video["message"] = str(e)
        video["updated_at"] = datetime.now()

        # Automatically refund charged credit on failed pipeline execution
        charged = int(video.get("credit_charged", 0))
        if charged > 0:
            user["credits"] = int(user.get("credits", 0)) + charged
            video["credit_charged"] = 0
            upsert_user(user)
            record_credit_transaction(user["id"], +charged, user["credits"], "Refund: processing failed", project_id)

        upsert_video(video)
        import traceback
        traceback.print_exc()


async def _get_or_build_transcript_for_lang(
    video: Optional[dict],
    requested_lang: Optional[str],
) -> Tuple[Optional[dict], str]:
    """Return transcript in the requested language (default 'en'), translating/transcribing cleanly on demand."""
    if not video:
        return None, "en"
    from app.services.transcription import extract_audio, parse_subtitle_file
    from app.services.transcription.subtitle_parser import is_english_transcript
    from app.services.transcription.whisper_service import (
        detect_audio_language_from_file,
        normalize_subtitle_language,
        transcribe_audio,
    )

    req_l = normalize_subtitle_language(requested_lang)
    by_lang = video.setdefault("transcripts_by_lang", {})

    def _matches(tr_obj: Optional[dict], require_audio_meta: bool = True) -> bool:
        if not tr_obj or not tr_obj.get("segments"):
            return False
        if require_audio_meta and not tr_obj.get("detected_languages") and not tr_obj.get("detected_language"):
            return False
        t_lang = normalize_subtitle_language(tr_obj.get("language"))
        if req_l == "en":
            return is_english_transcript(tr_obj)
        if req_l == "original":
            det = tr_obj.get("detected_language")
            return bool(det and t_lang == det and tr_obj.get("language") == det)
        return t_lang == req_l and not tr_obj.get("translation_fallback")

    cached = by_lang.get(req_l)
    if _matches(cached, require_audio_meta=True):
        return cached, cached.get("language") or "en"

    primary = video.get("transcript")
    if _matches(primary, require_audio_meta=True):
        by_lang[req_l] = primary
        return primary, primary.get("language") or "en"

    proj_id = video.get("id", "")
    audio_candidate = settings.upload_path / proj_id / "audio.wav"
    audio_path = str(audio_candidate) if audio_candidate.exists() else None
    if not audio_path and video.get("filepath") and Path(video["filepath"]).exists():
        audio_path = await extract_audio(video["filepath"], proj_id)

    if audio_path and not video.get("detected_language"):
        det_lang, _ = await asyncio.to_thread(detect_audio_language_from_file, audio_path)
        video["detected_language"] = det_lang

    if req_l == "en" and (video.get("detected_language") or "en") == "en" and video.get("subtitle_file"):
        parsed_subs = parse_subtitle_file(video["subtitle_file"])
        if _matches(parsed_subs, require_audio_meta=False):
            parsed_subs["detected_language"] = "en"
            parsed_subs["detected_languages"] = ["en"]
            by_lang[req_l] = parsed_subs
            return parsed_subs, parsed_subs.get("language") or req_l

    if audio_path:
        built = await transcribe_audio(audio_path, target_language=req_l)
        if built and built.get("segments"):
            actual_l = built.get("language") or "en"
            by_lang[req_l] = built
            by_lang[actual_l] = built
            video["detected_language"] = built.get("detected_language") or video.get("detected_language")
            video["transcript"] = built
            if video.get("user_id"):
                upsert_video(video)
            return built, actual_l

    if primary and primary.get("segments"):
        return primary, primary.get("language") or "en"
    return None, "en"


def serialize_clip_response(clip: dict, video: Optional[dict] = None) -> ClipResponse:
    """Attach source video URL, resolution metadata, and synced subtitle cues for editor preview."""
    from app.services.clipping.clip_generator import build_preview_caption_cues
    from app.services.transcription.whisper_service import normalize_subtitle_language

    payload = dict(clip)
    if video is None:
        video = get_videos_db().get(clip.get("project_id", ""))
    if video and video.get("filepath") and Path(video["filepath"]).exists():
        proj_id = clip.get("project_id", "")
        payload["source_video_url"] = f"/uploads/{proj_id}/{Path(video['filepath']).name}"
        payload["source_resolution"] = video.get("resolution")
    elif video:
        payload["source_resolution"] = video.get("resolution")

    clip_lang = normalize_subtitle_language(clip.get("subtitle_language"))
    payload["subtitle_language"] = clip_lang
    det_lang = (video.get("detected_language") or (video.get("transcript") or {}).get("detected_language")) if video else None
    payload["detected_language"] = det_lang

    if not bool(clip.get("has_captions", True)):
        payload["subtitle_cues"] = []
        return ClipResponse(**payload)

    by_lang = (video.get("transcripts_by_lang") or {}) if video else {}
    tr_for_clip = by_lang.get(clip_lang) or (video.get("transcript") if video else None)

    ar_val = getattr(clip.get("aspect_ratio"), "value", clip.get("aspect_ratio", "9:16"))
    try:
        payload["subtitle_cues"] = build_preview_caption_cues(
            tr_for_clip,
            float(clip.get("start_time", 0.0)),
            float(clip.get("end_time", 0.0)),
            aspect_ratio=str(ar_val or "9:16"),
            fallback_text=str(clip.get("transcript_excerpt") or ""),
        )
    except Exception:
        payload["subtitle_cues"] = []
    return ClipResponse(**payload)


@router.get("/project/{project_id}", response_model=ClipListResponse)
async def list_clips(project_id: str, user: dict = Depends(get_current_user)):
    """List all clips for a project owned by the current user."""
    video = _verify_project_access(project_id, user)
    clips = [
        serialize_clip_response(c, video) for c in _clips_db.values()
        if c["project_id"] == project_id
    ]
    clips.sort(key=lambda c: c.engagement_score, reverse=True)
    return ClipListResponse(clips=clips, total=len(clips))


@router.get("/{clip_id}", response_model=ClipResponse)
async def get_clip(clip_id: str, user: dict = Depends(get_current_user)):
    """Get a specific clip (ownership enforced)."""
    clip, video = _verify_clip_access(clip_id, user)
    return serialize_clip_response(clip, video)


@router.get("/{clip_id}/subtitles")
async def get_clip_subtitles(
    clip_id: str,
    start_time: Optional[float] = None,
    end_time: Optional[float] = None,
    aspect_ratio: Optional[str] = None,
    subtitle_language: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    """Return word-timed subtitle cues for any trim window & language cleanly."""
    from app.services.clipping.clip_generator import build_preview_caption_cues
    from app.services.transcription.whisper_service import normalize_subtitle_language

    clip, video = _verify_clip_access(clip_id, user)
    st = float(clip["start_time"]) if start_time is None else float(start_time)
    et = float(clip["end_time"]) if end_time is None else float(end_time)
    if et <= st:
        raise HTTPException(status_code=400, detail="end_time must be greater than start_time")
    ar = aspect_ratio or getattr(clip.get("aspect_ratio"), "value", clip.get("aspect_ratio", "9:16"))
    req_lang = normalize_subtitle_language(subtitle_language or clip.get("subtitle_language"))
    tr_obj, actual_lang = await _get_or_build_transcript_for_lang(video, req_lang)
    cues = build_preview_caption_cues(
        tr_obj,
        st,
        et,
        aspect_ratio=str(ar or "9:16"),
        fallback_text=str(clip.get("transcript_excerpt") or ""),
    )
    return {
        "clip_id": clip_id,
        "start_time": st,
        "end_time": et,
        "aspect_ratio": ar,
        "subtitle_language": actual_lang,
        "detected_language": (tr_obj.get("detected_language") if tr_obj else None) or (video.get("detected_language") if video else None),
        "cues": cues,
    }


@router.put("/{clip_id}", response_model=ClipResponse)
async def update_clip(
    clip_id: str,
    data: ClipUpdateRequest,
    user: dict = Depends(get_current_user),
):
    """Update clip settings and re-render clip video when visual/trim params change."""
    clip, video = _verify_clip_access(clip_id, user)

    updates = data.model_dump(exclude_none=True)
    for color_key in ("subtitle_text_color", "subtitle_highlight_color", "subtitle_bg_color"):
        if color_key in data.model_fields_set and getattr(data, color_key) is None:
            updates[color_key] = None
        elif color_key in updates:
            updates[color_key] = str(updates[color_key]).strip() or None

    from app.services.transcription.whisper_service import normalize_subtitle_language
    if "add_captions" in updates:
        updates["has_captions"] = updates.pop("add_captions")
    if "subtitle_language" in updates:
        updates["subtitle_language"] = normalize_subtitle_language(updates["subtitle_language"])
    if "crop_mode" in updates:
        updates["crop_mode"] = "manual" if updates["crop_mode"] == "manual" else "auto"
    elif any(k in updates for k in ("speaker_x_norm", "crop_y_norm", "crop_zoom")):
        updates["crop_mode"] = "manual"

    if updates.get("crop_mode") == "auto":
        updates.setdefault("crop_zoom", 1.0)

    render_keys = {
        "start_time", "end_time", "preset", "aspect_ratio",
        "caption_template", "subtitle_font_size", "subtitle_font",
        "subtitle_text_color", "subtitle_highlight_color", "subtitle_bg_color",
        "subtitle_outline", "subtitle_position", "subtitle_animation", "subtitle_word_highlight",
        "subtitle_language", "has_captions", "add_zoom", "remove_silence", "normalize_audio",
        "speaker_x_norm", "crop_y_norm", "crop_zoom", "crop_mode",
    }
    needs_rerender = bool(render_keys.intersection(updates.keys()))

    clip.update(updates)
    if clip["end_time"] <= clip["start_time"]:
        raise HTTPException(status_code=400, detail="end_time must be greater than start_time")
    clip["duration"] = round(float(clip["end_time"]) - float(clip["start_time"]), 2)

    if needs_rerender:
        if not (video and video.get("filepath") and Path(video["filepath"]).exists()):
            raise HTTPException(
                status_code=400,
                detail="Source video was deleted after clipping; rendered clip remains available for playback and download.",
            )
        from app.services.clipping.clip_generator import render_single_clip

        tr_for_render = video.get("transcript")
        if bool(clip.get("has_captions", True)):
            req_lang = normalize_subtitle_language(clip.get("subtitle_language"))
            tr_for_render, actual_lang = await _get_or_build_transcript_for_lang(video, req_lang)
            clip["subtitle_language"] = actual_lang

        limits = get_plan_limits(user.get("plan", "free"))
        clip_filename = Path(clip.get("video_url") or f"{clip_id}.mp4").name
        thumb_filename = Path(clip.get("thumbnail_url") or f"thumb_{clip_id}.jpg").name
        preset_val = getattr(clip.get("preset"), "value", clip.get("preset", "podcast"))
        ar_val = getattr(clip.get("aspect_ratio"), "value", clip.get("aspect_ratio", "9:16"))
        tmpl_val = getattr(clip.get("caption_template"), "value", clip.get("caption_template", "karaoke"))
        mode_val = "manual" if clip.get("crop_mode") == "manual" else "auto"

        rendered = await render_single_clip(
            source_path=video["filepath"],
            project_id=clip["project_id"],
            clip_filename=clip_filename,
            thumb_filename=thumb_filename,
            start_time=clip["start_time"],
            end_time=clip["end_time"],
            preset=preset_val,
            aspect_ratio=ar_val,
            caption_template=tmpl_val,
            subtitle_font_size=int(clip.get("subtitle_font_size") or 44),
            subtitle_font=str(clip.get("subtitle_font") or "auto"),
            subtitle_text_color=clip.get("subtitle_text_color"),
            subtitle_highlight_color=clip.get("subtitle_highlight_color"),
            subtitle_bg_color=clip.get("subtitle_bg_color"),
            subtitle_outline=str(clip.get("subtitle_outline") or "auto"),
            subtitle_position=str(clip.get("subtitle_position") or "bottom"),
            subtitle_animation=str(clip.get("subtitle_animation") or "auto"),
            subtitle_word_highlight=bool(clip.get("subtitle_word_highlight", True)),
            add_captions=bool(clip.get("has_captions", True)),
            add_zoom=bool(clip.get("add_zoom", True)),
            remove_silence=bool(clip.get("remove_silence", False)),
            normalize_audio=bool(clip.get("normalize_audio", True)),
            max_resolution=limits.get("max_resolution", "720p"),
            watermark=bool(limits.get("watermark", False)),
            speaker_x_norm=clip.get("speaker_x_norm") if mode_val == "manual" else None,
            crop_y_norm=clip.get("crop_y_norm") if mode_val == "manual" else None,
            crop_zoom=float(clip.get("crop_zoom") or 1.0) if mode_val == "manual" else 1.0,
            crop_mode=mode_val,
            transcript=tr_for_render,
            fallback_text=clip.get("transcript_excerpt", ""),
        )
        clip["video_url"] = rendered["output_path"]
        clip["thumbnail_url"] = rendered["thumbnail_path"]
        clip["speaker_x_norm"] = rendered["speaker_x_norm"]
        clip["crop_y_norm"] = rendered["crop_y_norm"]
        clip["crop_zoom"] = rendered["crop_zoom"]
        clip["crop_mode"] = rendered["crop_mode"]
        clip["crop_keyframes"] = rendered.get("crop_keyframes")
        if rendered.get("quality_report"):
            clip["quality_report"] = rendered["quality_report"]

    upsert_clip(clip)
    return serialize_clip_response(clip, video)


@router.delete("/{clip_id}")
async def delete_clip(clip_id: str, user: dict = Depends(get_current_user)):
    """Delete a clip and clean up its media assets."""
    clip, video = _verify_clip_access(clip_id, user)
    proj_id = clip["project_id"]

    for rel in (clip.get("video_url"), clip.get("thumbnail_url")):
        if rel:
            stem_file = settings.output_path / proj_id / Path(rel).name
            stem_file.unlink(missing_ok=True)
            if stem_file.suffix == ".mp4":
                stem_file.with_suffix(".srt").unlink(missing_ok=True)
                stem_file.with_suffix(".ass").unlink(missing_ok=True)

    del _clips_db[clip_id]
    delete_clip_record(clip_id)

    if video is not None:
        remaining = sum(1 for c in _clips_db.values() if c["project_id"] == proj_id)
        video["clips_count"] = remaining
        upsert_video(video)

    return {"message": "Clip deleted"}


def get_clips_db():
    return _clips_db
