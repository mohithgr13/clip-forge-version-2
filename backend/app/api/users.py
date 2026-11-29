"""ClipForge AI - Users API Routes"""
from fastapi import APIRouter, Depends
from app.schemas.schemas import UserProfile, PlanInfo
from app.api.auth import get_current_user

router = APIRouter()

PLANS = {
    "free": PlanInfo(
        name="Free",
        price=0,
        features=[
            "3 video uploads per month",
            "5 clips per video",
            "Basic editing presets",
            "720p exports",
            "Watermarked output",
        ],
        limits={"uploads_per_month": 3, "clips_per_video": 5, "max_resolution": "720p"},
    ),
    "pro": PlanInfo(
        name="Pro",
        price=29,
        features=[
            "25 video uploads per month",
            "15 clips per video",
            "All editing presets",
            "1080p HD exports",
            "No watermark",
            "Premium caption styles",
            "Priority processing",
        ],
        limits={"uploads_per_month": 25, "clips_per_video": 15, "max_resolution": "1080p"},
    ),
    "business": PlanInfo(
        name="Business",
        price=79,
        features=[
            "Unlimited video uploads",
            "30 clips per video",
            "All editing presets",
            "4K exports",
            "No watermark",
            "Batch processing",
            "Priority rendering",
            "Team collaboration (5 seats)",
            "API access",
            "Custom branding",
        ],
        limits={"uploads_per_month": -1, "clips_per_video": 30, "max_resolution": "4k"},
    ),
}


@router.get("/plans")
async def get_plans():
    """Get available subscription plans."""
    return PLANS


@router.get("/profile", response_model=UserProfile)
async def get_profile(user: dict = Depends(get_current_user)):
    """Get user profile."""
    return UserProfile(**user)
