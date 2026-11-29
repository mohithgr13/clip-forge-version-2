"""ClipForge AI - Clips API Routes"""
import uuid
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from app.schemas.schemas import (
    ClipGenerateRequest, ClipResponse, ClipListResponse,
    ClipUpdateRequest, ProcessingStatus, ClipCategory, EditingPreset, AspectRatio
)
from app.api.auth import get_current_user
from app.api.videos import get_videos_db

router = APIRouter()

# In-memory clips store
_clips_db: dict = {}


@router.post("/generate")
async def generate_clips(
    data: ClipGenerateRequest,
    background_tasks: BackgroundTasks,
    force: bool = False,
    user: dict = Depends(get_current_user),
):
    """Start AI clip generation for a project (idempotent unless force=True)."""
    videos = get_videos_db()
    video = videos.get(data.project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    active_statuses = {
        ProcessingStatus.DOWNLOADING,
        ProcessingStatus.EXTRACTING_AUDIO,
        ProcessingStatus.TRANSCRIBING,
        ProcessingStatus.ANALYZING,
        ProcessingStatus.GENERATING_CLIPS,
        ProcessingStatus.RENDERING,
    }
    if video.get("status") in active_statuses:
        return {
            "project_id": data.project_id,
            "status": video["status"],
            "message": "Processing is already in progress.",
        }
    if video.get("status") == ProcessingStatus.COMPLETED and not force:
        return {
            "project_id": data.project_id,
            "status": video["status"],
            "message": "Clips already generated.",
        }

    video["status"] = ProcessingStatus.EXTRACTING_AUDIO
    video["progress"] = 12
    video["current_step"] = "Starting AI analysis..."
    video["message"] = ""

    background_tasks.add_task(
        process_video_pipeline,
        project_id=data.project_id,
        config=data.model_dump(),
        user=user,
    )

    return {
        "project_id": data.project_id,
        "status": ProcessingStatus.EXTRACTING_AUDIO,
        "message": "AI analysis started. This may take a moment.",
    }


async def process_video_pipeline(project_id: str, config: dict, user: dict):
    """Full video processing pipeline (runs in background)."""
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        return

    try:
        filepath = video.get("filepath")
        if not filepath and video.get("source_type") == "youtube" and video.get("youtube_url"):
            video["status"] = ProcessingStatus.DOWNLOADING
            video["progress"] = 5
            video["current_step"] = "Downloading YouTube video..."

            def _on_dl_progress(pct: float, step_text: str):
                video["progress"] = pct
                video["current_step"] = step_text

            from app.services.youtube.downloader import download_youtube_video
            dl = await download_youtube_video(
                url=video["youtube_url"],
                project_id=project_id,
                progress_callback=_on_dl_progress,
            )
            filepath = dl["filepath"]
            video["filepath"] = filepath
            video["filename"] = Path(filepath).name if filepath else "source.mp4"
            video["subtitle_file"] = dl.get("subtitle_file")
            video["duration"] = dl["duration"]
            video["resolution"] = dl["resolution"]

        if not filepath:
            video["status"] = ProcessingStatus.FAILED
            video["progress"] = 0
            video["current_step"] = "Missing video file"
            video["message"] = "No video file found for this project."
            return

        # Step 1 & 2: Fast subtitle/cached transcript check before heavy WAV+Whisper
        from app.services.transcription import extract_audio, parse_subtitle_file
        from app.services.transcription.whisper_service import transcribe_audio

        transcript = None
        existing_transcript = video.get("transcript")
        if existing_transcript and existing_transcript.get("segments"):
            transcript = existing_transcript
            video["status"] = ProcessingStatus.TRANSCRIBING
            video["progress"] = 52
            video["current_step"] = "Reusing cached transcript..."

        if transcript is None and video.get("subtitle_file"):
            parsed_subs = parse_subtitle_file(video["subtitle_file"])
            if parsed_subs and parsed_subs.get("segments"):
                transcript = parsed_subs
                video["transcript"] = transcript
                video["status"] = ProcessingStatus.TRANSCRIBING
                video["progress"] = 52
                video["current_step"] = f"Loaded YouTube captions ({len(parsed_subs['segments'])} segments)!"

        if transcript is None:
            video["status"] = ProcessingStatus.EXTRACTING_AUDIO
            video["progress"] = 18
            video["current_step"] = "Extracting audio with FFmpeg..."

            audio_path = await extract_audio(filepath, project_id)

            video["status"] = ProcessingStatus.TRANSCRIBING
            video["progress"] = 30
            video["current_step"] = "Transcribing speech with Whisper AI..."

            def _on_whisper_progress(frac: float, cur_sec: float, tot_sec: float, seg_count: int):
                video["progress"] = round(30.0 + frac * 24.0, 1)
                video["current_step"] = (
                    f"Transcribing speech ({int(cur_sec)}s / {int(tot_sec)}s • {seg_count} segments)..."
                )

            transcript = await transcribe_audio(audio_path, progress_callback=_on_whisper_progress)
            video["transcript"] = transcript

        # Step 3: AI Analysis
        video["status"] = ProcessingStatus.ANALYZING
        video["progress"] = 58
        video["current_step"] = "AI analyzing hooks & high-engagement moments..."

        from app.services.analysis.interest_detector import analyze_transcript
        candidates = await analyze_transcript(
            transcript=transcript,
            duration=float(video.get("duration") or 0),
            min_duration=config.get("min_duration", 15),
            max_duration=config.get("max_duration", 60),
            max_clips=config.get("max_clips", 5),
            categories=config.get("categories"),
        )

        # Clear any old clips from previous attempts on this project
        old_clip_ids = [cid for cid, c in _clips_db.items() if c["project_id"] == project_id]
        for cid in old_clip_ids:
            del _clips_db[cid]

        # Step 4: Generate clips with per-clip progress
        video["status"] = ProcessingStatus.GENERATING_CLIPS
        video["progress"] = 70
        video["current_step"] = f"Preparing to render {len(candidates)} clips..."

        def _on_render_progress(done_idx: int, total_cnt: int, step_text: str):
            frac = done_idx / max(1, total_cnt)
            video["progress"] = round(70.0 + frac * 22.0, 1)
            video["current_step"] = step_text

        from app.services.clipping.clip_generator import generate_clip_files
        clips = await generate_clip_files(
            source_path=filepath,
            candidates=candidates,
            project_id=project_id,
            preset=config.get("preset", "podcast"),
            aspect_ratio=config.get("aspect_ratio", "9:16"),
            add_captions=config.get("add_captions", True),
            add_zoom=config.get("add_zoom", True),
            transcript=transcript,
            progress_callback=_on_render_progress,
        )

        if not clips:
            raise RuntimeError("No clips could be rendered from this video.")

        # Step 5: Store clips
        video["status"] = ProcessingStatus.RENDERING
        video["progress"] = 95
        video["current_step"] = "Finalizing clips..."

        for clip_data in clips:
            clip_id = str(uuid.uuid4())
            clip_record = {
                "id": clip_id,
                "project_id": project_id,
                "title": clip_data["title"],
                "description": clip_data.get("description", ""),
                "category": clip_data.get("category", ClipCategory.INFORMATIVE),
                "start_time": clip_data["start_time"],
                "end_time": clip_data["end_time"],
                "duration": round(clip_data["end_time"] - clip_data["start_time"], 2),
                "engagement_score": clip_data.get("engagement_score", 60),
                "preset": config.get("preset", EditingPreset.PODCAST),
                "aspect_ratio": config.get("aspect_ratio", AspectRatio.VERTICAL),
                "has_captions": config.get("add_captions", True),
                "add_zoom": config.get("add_zoom", True),
                "transcript_excerpt": clip_data.get("transcript_excerpt", ""),
                "video_url": clip_data.get("output_path", ""),
                "thumbnail_url": clip_data.get("thumbnail_path", ""),
                "status": ProcessingStatus.COMPLETED,
                "created_at": datetime.now(),
            }
            _clips_db[clip_id] = clip_record

        video["status"] = ProcessingStatus.COMPLETED
        video["progress"] = 100
        video["current_step"] = "Complete!"
        video["clips_count"] = len(clips)
        video["updated_at"] = datetime.now()
        video["message"] = f"Generated {len(clips)} clips successfully."

        user["videos_processed"] = user.get("videos_processed", 0) + 1
        user["clips_generated"] = user.get("clips_generated", 0) + len(clips)

    except Exception as e:
        video["status"] = ProcessingStatus.FAILED
        video["progress"] = 0
        video["current_step"] = "Failed"
        video["message"] = str(e)
        video["updated_at"] = datetime.now()
        import traceback
        traceback.print_exc()


@router.get("/project/{project_id}", response_model=ClipListResponse)
async def list_clips(project_id: str, user: dict = Depends(get_current_user)):
    """List all clips for a project."""
    clips = [
        ClipResponse(**c) for c in _clips_db.values()
        if c["project_id"] == project_id
    ]
    clips.sort(key=lambda c: c.engagement_score, reverse=True)
    return ClipListResponse(clips=clips, total=len(clips))


@router.get("/{clip_id}", response_model=ClipResponse)
async def get_clip(clip_id: str, user: dict = Depends(get_current_user)):
    """Get a specific clip."""
    clip = _clips_db.get(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    return ClipResponse(**clip)


@router.put("/{clip_id}", response_model=ClipResponse)
async def update_clip(
    clip_id: str,
    data: ClipUpdateRequest,
    user: dict = Depends(get_current_user),
):
    """Update clip settings and re-render clip video when visual/trim params change."""
    clip = _clips_db.get(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")

    updates = data.model_dump(exclude_none=True)
    if "add_captions" in updates:
        updates["has_captions"] = updates.pop("add_captions")

    render_keys = {"start_time", "end_time", "preset", "aspect_ratio", "has_captions", "add_zoom"}
    needs_rerender = bool(render_keys.intersection(updates.keys()))

    clip.update(updates)
    if clip["end_time"] <= clip["start_time"]:
        raise HTTPException(status_code=400, detail="end_time must be greater than start_time")
    clip["duration"] = round(float(clip["end_time"]) - float(clip["start_time"]), 2)

    if needs_rerender:
        videos = get_videos_db()
        video = videos.get(clip["project_id"])
        if video and video.get("filepath"):
            from app.services.clipping.clip_generator import render_single_clip

            clip_filename = Path(clip.get("video_url") or f"{clip_id}.mp4").name
            thumb_filename = Path(clip.get("thumbnail_url") or f"thumb_{clip_id}.jpg").name
            preset_val = getattr(clip.get("preset"), "value", clip.get("preset", "podcast"))
            ar_val = getattr(clip.get("aspect_ratio"), "value", clip.get("aspect_ratio", "9:16"))

            rendered = await render_single_clip(
                source_path=video["filepath"],
                project_id=clip["project_id"],
                clip_filename=clip_filename,
                thumb_filename=thumb_filename,
                start_time=clip["start_time"],
                end_time=clip["end_time"],
                preset=preset_val,
                aspect_ratio=ar_val,
                add_captions=bool(clip.get("has_captions", True)),
                add_zoom=bool(clip.get("add_zoom", True)),
                transcript=video.get("transcript"),
                fallback_text=clip.get("transcript_excerpt", ""),
            )
            clip["video_url"] = rendered["output_path"]
            clip["thumbnail_url"] = rendered["thumbnail_path"]

    return ClipResponse(**clip)


@router.delete("/{clip_id}")
async def delete_clip(clip_id: str, user: dict = Depends(get_current_user)):
    """Delete a clip."""
    if clip_id not in _clips_db:
        raise HTTPException(status_code=404, detail="Clip not found")
    del _clips_db[clip_id]
    return {"message": "Clip deleted"}


def get_clips_db():
    return _clips_db
