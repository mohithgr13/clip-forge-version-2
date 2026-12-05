"""ClipForge AI - Projects API Routes"""
import shutil
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, BackgroundTasks
from app.schemas.schemas import (
    ProjectResponse, ProjectListResponse, DashboardStats, ProcessingStatus,
    ClipResponse, ClipGenerateRequest, ClipUpdateRequest,
    YouTubeURLRequest
)
from app.core.config import settings
from app.core.database import delete_video_record
from app.api.auth import get_current_user
from app.api.videos import get_videos_db, upload_video, ingest_youtube, stop_live_capture
from app.api.clips import (
    get_clips_db, queue_clip_generation,
    serialize_clip_response,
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
        clips_ready=int(v.get("clips_ready") or v.get("clips_count") or 0),
        is_live=bool(v.get("is_live", False)),
        first_clip_ready_ms=v.get("first_clip_ready_ms"),
        perf_summary=v.get("perf_summary"),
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
        credits_remaining=int(user.get("credits", 0)),
        plan=user.get("plan", "free"),
        recent_projects=recent_projects,
    )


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


@router.post("/live")
async def projects_live_alias(
    data: YouTubeURLRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(get_current_user),
):
    data.is_live = True
    return await ingest_youtube(data=data, background_tasks=background_tasks, user=user)


@router.post("/{project_id}/stop-live")
async def projects_stop_live_alias(
    project_id: str,
    user: dict = Depends(get_current_user),
):
    return await stop_live_capture(video_id=project_id, user=user)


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


@router.post("/{project_id}/generate")
async def project_generate_clips(
    project_id: str,
    background_tasks: BackgroundTasks,
    req: Optional[ClipGenerateRequest] = None,
    force: bool = False,
    user: dict = Depends(get_current_user),
):
    """Queue AI clip generation for a project with credit & plan validation."""
    if req is None:
        req = ClipGenerateRequest(project_id=project_id)
    return await queue_clip_generation(
        project_id=project_id,
        req=req,
        background_tasks=background_tasks,
        force=force,
        user=user,
    )


@router.get("/{project_id}/clips", response_model=List[ClipResponse])
async def project_list_clips(
    project_id: str,
    user: dict = Depends(get_current_user),
):
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    clips_db = get_clips_db()
    clips = [
        serialize_clip_response(c, video) for c in clips_db.values()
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
    """Delete a project, its clips, and media files on disk."""
    videos = get_videos_db()
    video = videos.get(project_id)
    if not video:
        raise HTTPException(status_code=404, detail="Project not found")
    if video["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    shutil.rmtree(settings.upload_path / project_id, ignore_errors=True)
    shutil.rmtree(settings.output_path / project_id, ignore_errors=True)

    clips_db = get_clips_db()
    for cid in [c_id for c_id, c in clips_db.items() if c.get("project_id") == project_id]:
        del clips_db[cid]

    del videos[project_id]
    delete_video_record(project_id)
    return {"message": "Project deleted"}
