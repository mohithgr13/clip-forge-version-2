"""ClipForge AI - Projects API Routes"""
import uuid
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, BackgroundTasks
from typing import Optional, List
from app.schemas.schemas import (
    ProjectResponse, ProjectListResponse, DashboardStats, ProcessingStatus,
    ClipResponse, ClipListResponse, ClipGenerateRequest, ClipUpdateRequest,
    YouTubeURLRequest, VideoUploadResponse
)
from app.api.auth import get_current_user
from app.api.videos import get_videos_db, upload_video, ingest_youtube
from app.api.clips import (
    get_clips_db, process_video_pipeline,
    list_clips as api_list_clips,
    get_clip as api_get_clip,
    update_clip as api_update_clip,
    delete_clip as api_delete_clip
)

router = APIRouter()


def _to_project_response(v: dict) -> ProjectResponse:
    return ProjectResponse(
        id=v["id"],
        user_id=v["user_id"],
        title=v.get("title", "Untitled"),
        source_type=v.get("source_type", "upload"),
        source_url=v.get("youtube_url"),
        video_path=v.get("filepath"),
        duration=v.get("duration"),
        resolution=v.get("resolution"),
        status=v.get("status", ProcessingStatus.PENDING),
        progress=v.get("progress", 0.0),
        current_step=v.get("current_step", ""),
        message=v.get("message", ""),
        clips_count=v.get("clips_count", 0),
        created_at=v.get("created_at", datetime.now()),
        updated_at=v.get("updated_at"),
    )


@router.get("/", response_model=ProjectListResponse)
async def list_projects(
    skip: int = 0,
    limit: int = 20,
    user: dict = Depends(get_current_user),
):
    """List all projects for the current user."""
    videos = get_videos_db()
    user_projects = [
        v for v in videos.values() if v.get("user_id") == user["id"]
    ]
    user_projects.sort(key=lambda x: str(x.get("created_at", "")), reverse=True)
    
    projects = [_to_project_response(v) for v in user_projects[skip:skip + limit]]
    
    return ProjectListResponse(projects=projects, total=len(user_projects))


@router.get("/dashboard", response_model=DashboardStats)
async def get_dashboard(user: dict = Depends(get_current_user)):
    """Get dashboard statistics."""
    videos = get_videos_db()
    user_projects = [
        v for v in videos.values() if v.get("user_id") == user["id"]
    ]
    
    total_clips = sum(v.get("clips_count", 0) for v in user_projects)
    
    recent = sorted(
        user_projects, key=lambda x: str(x.get("created_at", "")), reverse=True
    )[:5]
    
    recent_projects = [_to_project_response(v) for v in recent]
    
    return DashboardStats(
        total_videos=len(user_projects),
        total_clips=total_clips,
        credits_remaining=user.get("credits", 10),
        plan=user.get("plan", "free"),
        recent_projects=recent_projects,
    )


# Alias upload & youtube under /projects
@router.post("/upload")
async def projects_upload_alias(
    file: UploadFile = File(...),
    title: str = Form("Untitled Video"),
    user: dict = Depends(get_current_user),
):
    return await upload_video(file=file, title=title, user=user)


@router.post("/youtube")
async def projects_youtube_alias(
    data: YouTubeURLRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    return await ingest_youtube(data=data, background_tasks=background_tasks, user=user)


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(project_id: str, user: dict = Depends(get_current_user)):
    """Get a specific project."""
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")
    
    return _to_project_response(video)


# Clips sub-routes under /projects/{project_id}/...
@router.post("/{project_id}/generate")
async def project_generate_clips(
    project_id: str,
    background_tasks: BackgroundTasks,
    req: Optional[ClipGenerateRequest] = None,
    force: bool = False,
    user: dict = Depends(get_current_user),
):
    if req is None:
        req = ClipGenerateRequest(project_id=project_id)
    videos = get_videos_db()
    video = videos.get(project_id)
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
        return {"message": "Processing is already in progress.", "status": video["status"]}
    if video.get("status") == ProcessingStatus.COMPLETED and not force:
        return {"message": "Clips already generated.", "status": video["status"]}

    video["status"] = ProcessingStatus.EXTRACTING_AUDIO
    video["progress"] = 10
    video["current_step"] = "Starting AI analysis..."
    video["message"] = ""

    background_tasks.add_task(
        process_video_pipeline,
        project_id=project_id,
        config=req.model_dump(),
        user=user,
    )
    return {"message": "AI clip generation queued successfully"}


@router.get("/{project_id}/clips", response_model=List[ClipResponse])
async def project_list_clips(
    project_id: str,
    user: dict = Depends(get_current_user),
):
    clips_db = get_clips_db()
    clips = [
        ClipResponse(**c) for c in clips_db.values()
        if c["project_id"] == project_id
    ]
    clips.sort(key=lambda c: c.engagement_score, reverse=True)
    return clips


@router.get("/{project_id}/clips/{clip_id}", response_model=ClipResponse)
async def project_get_clip(
    project_id: str,
    clip_id: str,
    user: dict = Depends(get_current_user),
):
    return await api_get_clip(clip_id=clip_id, user=user)


@router.put("/{project_id}/clips/{clip_id}", response_model=ClipResponse)
async def project_update_clip(
    project_id: str,
    clip_id: str,
    data: ClipUpdateRequest,
    user: dict = Depends(get_current_user),
):
    return await api_update_clip(clip_id=clip_id, data=data, user=user)


@router.delete("/{project_id}/clips/{clip_id}")
async def project_delete_clip(
    project_id: str,
    clip_id: str,
    user: dict = Depends(get_current_user),
):
    return await api_delete_clip(clip_id=clip_id, user=user)


@router.delete("/{project_id}")
async def delete_project(project_id: str, user: dict = Depends(get_current_user)):
    """Delete a project."""
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")
    
    # Clean up files
    import shutil
    from pathlib import Path
    from app.core.config import settings
    project_dir = Path(settings.UPLOAD_DIR) / project_id
    if project_dir.exists():
        shutil.rmtree(project_dir, ignore_errors=True)
    output_dir = Path(settings.OUTPUT_DIR) / project_id
    if output_dir.exists():
        shutil.rmtree(output_dir, ignore_errors=True)
    
    del videos[project_id]
    return {"message": "Project deleted"}
