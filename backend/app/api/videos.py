"""ClipForge AI - Video Upload & Ingestion API Routes"""
import re
import uuid
import time
import subprocess
import json
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends, BackgroundTasks
from app.schemas.schemas import (
    VideoUploadResponse, YouTubeURLRequest, ProcessingStatus,
    ProcessingStatusResponse
)
from app.core.config import settings
from app.core.plans import get_plan_limits
from app.core.database import upsert_video, count_user_monthly_uploads
from app.api.auth import get_current_user, get_initial_stores

router = APIRouter()

# Hybrid persistent store: active in-memory dicts synced with SQLite
_videos_db, _ = get_initial_stores()


def _enforce_upload_quota(user: dict) -> dict:
    """Validate user has remaining credits and monthly upload quota."""
    limits = get_plan_limits(user.get("plan", "free"))
    monthly_limit = int(limits.get("uploads_per_month", 3))
    if monthly_limit > 0:
        used = count_user_monthly_uploads(user["id"])
        if used >= monthly_limit:
            raise HTTPException(
                status_code=403,
                detail=(
                    f"Monthly upload limit reached ({used}/{monthly_limit} on {user.get('plan', 'free')} plan). "
                    "Upgrade your plan on /pricing for higher limits."
                ),
            )
    if int(user.get("credits", 0)) < 1:
        raise HTTPException(
            status_code=402,
            detail="Insufficient credits (0 remaining). Upgrade your plan to continue processing videos.",
        )
    return limits


def get_video_info(filepath: str) -> dict:
    """Extract video metadata using ffprobe."""
    try:
        cmd = [
            "ffprobe", "-v", "quiet", "-print_format", "json",
            "-show_format", "-show_streams", filepath
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if result.returncode == 0:
            data = json.loads(result.stdout)
            fmt = data.get("format", {})
            video_stream = None
            for s in data.get("streams", []):
                if s.get("codec_type") == "video":
                    video_stream = s
                    break
            return {
                "duration": float(fmt.get("duration", 0)),
                "resolution": f"{video_stream['width']}x{video_stream['height']}" if video_stream else "unknown",
                "size": int(fmt.get("size", 0)),
            }
    except Exception:
        pass
    return {"duration": 0, "resolution": "unknown", "size": 0}


@router.post("/upload", response_model=VideoUploadResponse)
async def upload_video(
    file: UploadFile = File(...),
    title: str = Form("Untitled Video"),
    user: dict = Depends(get_current_user),
):
    """Upload a video file for processing."""
    limits = _enforce_upload_quota(user)

    allowed = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".flv"}
    ext = Path(file.filename or "").suffix.lower()
    if ext not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format: {ext}. Allowed: {', '.join(sorted(allowed))}"
        )

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    project_id = str(uuid.uuid4())
    upload_dir = settings.upload_path / project_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    filepath = upload_dir / f"source{ext}"

    file_size = 0
    with open(filepath, "wb") as f:
        while chunk := await file.read(1024 * 1024):
            file_size += len(chunk)
            if file_size > max_bytes:
                filepath.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"File too large. Max: {settings.MAX_UPLOAD_SIZE_MB}MB"
                )
            f.write(chunk)

    info = get_video_info(str(filepath))
    max_dur_min = int(limits.get("max_duration_minutes", 300))
    max_dur_sec = max_dur_min * 60
    if info["duration"] and info["duration"] > max_dur_sec:
        filepath.unlink(missing_ok=True)
        raise HTTPException(
            status_code=403,
            detail=f"Video duration exceeds your plan limit ({max_dur_min} min / {max_dur_min / 60:.1f} hr).",
        )

    video_data = {
        "id": project_id,
        "user_id": user["id"],
        "title": title,
        "source_type": "upload",
        "filename": file.filename,
        "filepath": str(filepath),
        "file_size": file_size,
        "duration": info["duration"],
        "resolution": info["resolution"],
        "status": ProcessingStatus.PENDING,
        "progress": 10,
        "current_step": "Uploaded. Ready for AI processing.",
        "message": "Video uploaded successfully.",
        "clips_count": 0,
        "credit_charged": 0,
        "created_at": datetime.now(),
    }
    _videos_db[project_id] = video_data
    upsert_video(video_data)

    return VideoUploadResponse(
        id=project_id,
        project_id=project_id,
        filename=file.filename or f"source{ext}",
        file_size=file_size,
        duration=info["duration"],
        resolution=info["resolution"],
        status=ProcessingStatus.PENDING,
    )


@router.post("/youtube")
async def ingest_youtube(
    data: YouTubeURLRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Download and ingest a YouTube VOD or live stream URL for AI processing."""
    submitted_at = time.time()
    limits = _enforce_upload_quota(user)

    from app.services.youtube.live_stream import is_live_url_candidate
    raw_url = (data.url or "").strip()
    is_live = bool(getattr(data, "is_live", False) or is_live_url_candidate(raw_url))

    patterns = [
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/watch\?(?:.*&)?v=([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/shorts/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/embed/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/live/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?youtu\.be/([a-zA-Z0-9_-]{11})',
    ]
    video_id = None
    for p in patterns:
        m = re.search(p, raw_url)
        if m:
            video_id = m.group(1)
            break

    is_direct_stream = (
        ".m3u8" in raw_url.lower()
        or raw_url.lower().startswith(("rtmp://", "rtmps://", "srt://", "http://", "https://"))
    )
    if not video_id and not (is_live and is_direct_stream):
        raise HTTPException(status_code=400, detail="Invalid YouTube or stream URL")

    if not raw_url.lower().endswith(".m3u8") and not raw_url.lower().startswith(("rtmp://", "rtmps://", "srt://")):
        from app.services.youtube.downloader import check_ytdlp_installed
        if not check_ytdlp_installed():
            raise HTTPException(
                status_code=503,
                detail="yt-dlp is not installed. Run: pip install yt-dlp"
            )

    plan_max_min = int(limits.get("max_duration_minutes", 300))
    if is_live:
        effective_max_min = min(plan_max_min, data.max_duration_minutes or plan_max_min)
    else:
        ceilings = [value for value in (settings.YOUTUBE_VOD_MAX_MINUTES, data.max_duration_minutes) if value and value > 0]
        effective_max_min = min(ceilings) if ceilings else 0

    project_id = str(uuid.uuid4())
    generation = None
    if data.generation is not None and not is_live:
        from pydantic import ValidationError
        from app.schemas.schemas import ClipGenerateRequest

        try:
            generation = ClipGenerateRequest.model_validate({**data.generation, "project_id": project_id})
        except ValidationError as error:
            raise HTTPException(status_code=422, detail="Invalid clip generation settings.") from error

    if is_live:
        video_data = {
            "id": project_id,
            "user_id": user["id"],
            "title": data.title or (f"Live Stream ({video_id})" if video_id else "Live Stream Capture"),
            "source_type": "live",
            "youtube_url": raw_url,
            "youtube_id": video_id or "live",
            "is_live": True,
            "max_duration_minutes": effective_max_min,
            "status": ProcessingStatus.PENDING,
            "progress": 10,
            "current_step": "Live stream queued with high priority...",
            "message": "Ready for rolling live capture & real-time clipping.",
            "duration": None,
            "resolution": None,
            "clips_count": 0,
            "clips_ready": 0,
            "credit_charged": 0,
            "created_at": datetime.now(),
        }
        _videos_db[project_id] = video_data
        upsert_video(video_data)
        return {
            "id": project_id,
            "project_id": project_id,
            "video_id": video_id or "live",
            "url": raw_url,
            "is_live": True,
            "status": ProcessingStatus.PENDING,
            "message": "Live stream priority project created. Real-time rolling clipping starting...",
        }

    video_data = {
        "id": project_id,
        "user_id": user["id"],
        "title": data.title or f"YouTube Video ({video_id})",
        "source_type": "youtube",
        "youtube_url": raw_url,
        "youtube_id": video_id,
        "is_live": False,
        "submitted_at": submitted_at,
        "max_duration_minutes": effective_max_min,
        "status": ProcessingStatus.PENDING if generation else ProcessingStatus.DOWNLOADING,
        "progress": 5,
        "current_step": "Downloading YouTube video...",
        "message": "",
        "duration": None,
        "resolution": None,
        "clips_count": 0,
        "clips_ready": 0,
        "credit_charged": 0,
        "created_at": datetime.now(),
    }
    _videos_db[project_id] = video_data
    upsert_video(video_data)

    if generation:
        from app.api.clips import queue_clip_generation

        try:
            queued = await queue_clip_generation(project_id, generation, background_tasks, False, user)
        except HTTPException as error:
            video_data.update(status=ProcessingStatus.FAILED, current_step="Submission rejected", message=str(error.detail))
            upsert_video(video_data)
            raise
        return {
            "id": project_id, "project_id": project_id, "video_id": video_id,
            "url": raw_url, "is_live": False, **queued,
        }

    background_tasks.add_task(
        _download_youtube_background,
        project_id=project_id,
        url=raw_url,
        max_duration=effective_max_min,
        subtitle_language=data.subtitle_language,
    )

    return {
        "id": project_id,
        "project_id": project_id,
        "video_id": video_id,
        "url": raw_url,
        "is_live": False,
        "status": ProcessingStatus.DOWNLOADING,
        "message": "YouTube video download started. Processing will begin automatically.",
    }


@router.post("/live")
async def ingest_live_stream(
    data: YouTubeURLRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    """Explicit live-stream ingestion alias setting is_live=True."""
    data.is_live = True
    return await ingest_youtube(data=data, background_tasks=background_tasks, user=user)


@router.post("/{video_id}/stop-live")
async def stop_live_capture(video_id: str, user: dict = Depends(get_current_user)):
    """Gracefully stop an active rolling live-stream capture while keeping delivered clips."""
    video = _videos_db.get(video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")
    from app.services.youtube.live_stream import request_live_stop
    stopped = request_live_stop(video_id)
    if stopped:
        video["current_step"] = "Stopping live stream cleanly & finalizing remaining window..."
        upsert_video(video)
    return {"project_id": video_id, "stop_requested": stopped}


async def _download_youtube_background(project_id: str, url: str, max_duration: int, subtitle_language: str = "en"):
    """Download YouTube video in background and update project."""
    video = _videos_db.get(project_id)
    if not video:
        return

    def _on_dl_progress(pct: float, step_text: str):
        if video.get("status") == ProcessingStatus.DOWNLOADING:
            video["progress"] = pct
            video["current_step"] = step_text

    try:
        import time as _t
        dl_t0 = _t.perf_counter()
        from app.services.youtube.downloader import download_youtube_video
        result = await download_youtube_video(
            url=url,
            project_id=project_id,
            max_duration_minutes=max_duration,
            progress_callback=_on_dl_progress,
            subtitle_language=subtitle_language,
        )
        video["ingestion_ms"] = round((_t.perf_counter() - dl_t0) * 1000.0, 1)
        video["filepath"] = result["filepath"]
        video["filename"] = Path(result["filepath"]).name
        video["subtitle_file"] = result.get("subtitle_file")
        video["duration"] = result["duration"]
        video["resolution"] = result["resolution"]
        video["title"] = (
            video["title"]
            if video["title"] != f"YouTube Video ({video.get('youtube_id', '')})"
            else result["title"]
        )
        video["status"] = ProcessingStatus.PENDING
        video["progress"] = 10
        video["current_step"] = "Download complete. Ready for AI processing."
        video["message"] = "Video downloaded successfully."
        video["updated_at"] = datetime.now()
        upsert_video(video)
    except Exception as e:
        video["status"] = ProcessingStatus.FAILED
        video["progress"] = 0
        video["current_step"] = "Download failed"
        video["message"] = str(e)
        video["updated_at"] = datetime.now()
        upsert_video(video)
        import traceback
        traceback.print_exc()


@router.get("/{video_id}/status", response_model=ProcessingStatusResponse)
async def get_video_status(video_id: str, user: dict = Depends(get_current_user)):
    """Get processing status of a video."""
    video = _videos_db.get(video_id)
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    return ProcessingStatusResponse(
        project_id=video_id,
        status=video["status"],
        progress=video.get("progress", 0),
        current_step=video.get("current_step", ""),
        message=video.get("message", ""),
        clips_ready=int(video.get("clips_ready") or video.get("clips_count") or 0),
        is_live=bool(video.get("is_live", False)),
        first_clip_ready_ms=video.get("first_clip_ready_ms"),
        perf_summary=video.get("perf_summary"),
    )


def get_videos_db():
    return _videos_db
