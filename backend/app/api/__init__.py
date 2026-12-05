"""ClipForge AI - API Router"""
from fastapi import APIRouter, Depends
from app.api.videos import router as videos_router
from app.api.projects import router as projects_router, get_dashboard
from app.api.clips import router as clips_router
from app.api.auth import router as auth_router, get_current_user
from app.api.users import router as users_router, get_plans
from app.api.admin import router as admin_router

router = APIRouter()

router.include_router(auth_router, prefix="/auth", tags=["Authentication"])
router.include_router(videos_router, prefix="/videos", tags=["Videos"])
router.include_router(projects_router, prefix="/projects", tags=["Projects"])
router.include_router(clips_router, prefix="/clips", tags=["Clips"])
router.include_router(users_router, prefix="/users", tags=["Users"])
router.include_router(admin_router, prefix="/admin", tags=["Admin"])

# Direct convenience aliases
@router.get("/dashboard")
async def root_dashboard_alias(user: dict = Depends(get_current_user)):
    return await get_dashboard(user=user)

@router.get("/plans")
async def root_plans_alias():
    return await get_plans()
