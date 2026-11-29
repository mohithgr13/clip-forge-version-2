"""ClipForge AI - Video Upload API Routes"""
import uuid
import shutil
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
from app.api.auth import get_current_user

router = APIRouter()

# In-memory video store
_videos_db: dict = {}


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
    # Validate file type
    allowed = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".flv"}
    ext = Path(file.filename).suffix.lower()
    if ext not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format: {ext}. Allowed: {', '.join(allowed)}"
        )

    # Validate file size
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    
    # Save file
    project_id = str(uuid.uuid4())
    upload_dir = settings.upload_path / project_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    filepath = upload_dir / f"source{ext}"

    file_size = 0
    with open(filepath, "wb") as f:
        while chunk := await file.read(1024 * 1024):  # 1MB chunks
            file_size += len(chunk)
            if file_size > max_bytes:
                filepath.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"File too large. Max: {settings.MAX_UPLOAD_SIZE_MB}MB"
                )
            f.write(chunk)

    # Get video info
    info = get_video_info(str(filepath))

    # Store project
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
        "created_at": datetime.now(),
    }
    _videos_db[project_id] = video_data

    return VideoUploadResponse(
        id=project_id,
        project_id=project_id,
        filename=file.filename,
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
    """Download and ingest a YouTube video for AI processing."""
    import re
    
    # Validate YouTube URL (supports watch?v=, watch?...&v=, shorts/, embed/, live/, youtu.be/)
    patterns = [
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/watch\?(?:.*&)?v=([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/shorts/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/embed/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?(?:[\w-]+\.)?youtube\.com/live/([a-zA-Z0-9_-]{11})',
        r'(?:https?://)?youtu\.be/([a-zA-Z0-9_-]{11})',
    ]
    video_id = None
    for p in patterns:
        m = re.search(p, data.url)
        if m:
            video_id = m.group(1)
            break
    
    if not video_id:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL")

    # Check yt-dlp availability
    from app.services.youtube.downloader import check_ytdlp_installed
    if not check_ytdlp_installed():
        raise HTTPException(
            status_code=503,
            detail="yt-dlp is not installed. Run: pip install yt-dlp"
        )

    project_id = str(uuid.uuid4())
    
    # Store project with YouTube source — status = downloading
    video_data = {
        "id": project_id,
        "user_id": user["id"],
        "title": data.title or f"YouTube Video ({video_id})",
        "source_type": "youtube",
        "youtube_url": data.url,
        "youtube_id": video_id,
        "status": ProcessingStatus.DOWNLOADING,
        "progress": 5,
        "current_step": "Downloading YouTube video...",
        "duration": None,
        "resolution": None,
        "created_at": datetime.now(),
    }
    _videos_db[project_id] = video_data

    # Start download in background
    background_tasks.add_task(
        _download_youtube_background,
        project_id=project_id,
        url=data.url,
        max_duration=getattr(data, 'max_duration_minutes', 60) or 60,
    )

    return {
        "id": project_id,
        "project_id": project_id,
        "video_id": video_id,
        "url": data.url,
        "status": ProcessingStatus.DOWNLOADING,
        "message": "YouTube video download started. Processing will begin automatically.",
    }


async def _download_youtube_background(project_id: str, url: str, max_duration: int):
    """Download YouTube video in background and update project."""
    video = _videos_db.get(project_id)
    if not video:
        return

    def _on_dl_progress(pct: float, step_text: str):
        if video.get("status") == ProcessingStatus.DOWNLOADING:
            video["progress"] = pct
            video["current_step"] = step_text

    try:
        from app.services.youtube.downloader import download_youtube_video
        result = await download_youtube_video(
            url=url,
            project_id=project_id,
            max_duration_minutes=max_duration,
            progress_callback=_on_dl_progress,
        )
        # Update project with downloaded file info
        video["filepath"] = result["filepath"]
        video["filename"] = Path(result["filepath"]).name
        video["subtitle_file"] = result.get("subtitle_file")
        video["duration"] = result["duration"]
        video["resolution"] = result["resolution"]
        video["title"] = video["title"] if video["title"] != f"YouTube Video ({video.get('youtube_id', '')})" else result["title"]
        video["status"] = ProcessingStatus.PENDING
        video["progress"] = 10
        video["current_step"] = "Download complete. Ready for AI processing."
        video["message"] = "Video downloaded successfully."
    except Exception as e:
        video["status"] = ProcessingStatus.FAILED
        video["progress"] = 0
        video["current_step"] = "Download failed"
        video["message"] = str(e)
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
    )


# Export for use by other modules
def get_videos_db():
    return _videos_db
