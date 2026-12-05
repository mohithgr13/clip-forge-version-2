"""ClipForge AI - SaaS Plan Definitions & Quota Helpers"""
from typing import Dict, Any
from app.schemas.schemas import PlanInfo

PLANS: Dict[str, PlanInfo] = {
    "free": PlanInfo(
        name="Free",
        price=0,
        features=[
            "3 video uploads per month",
            "Up to 5-hour (300 min) video input",
            "10 starting credits",
            "Up to 5 clips per video",
            "720p HD vertical & square exports",
            "All caption templates & AI quality checks",
            "ClipForge watermark included",
        ],
        limits={
            "uploads_per_month": 3,
            "clips_per_video": 5,
            "max_duration_minutes": 300,
            "max_resolution": "720p",
            "monthly_credits": 10,
            "watermark": True,
        },
    ),
    "pro": PlanInfo(
        name="Pro",
        price=29,
        features=[
            "25 video uploads per month",
            "Up to 5-hour (300 min) video input",
            "100 credits / month",
            "Up to 15 clips per video",
            "1080p Full HD exports",
            "No watermark",
            "Smart speaker framing & karaoke captions",
            "Priority AI processing",
        ],
        limits={
            "uploads_per_month": 25,
            "clips_per_video": 15,
            "max_duration_minutes": 300,
            "max_resolution": "1080p",
            "monthly_credits": 100,
            "watermark": False,
        },
    ),
    "business": PlanInfo(
        name="Business",
        price=79,
        features=[
            "Unlimited video uploads",
            "Up to 5-hour (300 min) video input",
            "500 credits / month",
            "Up to 30 clips per video",
            "1080p & 4K-ready exports",
            "No watermark",
            "Smart speaker framing & batch processing",
            "Priority queue & API access",
        ],
        limits={
            "uploads_per_month": -1,
            "clips_per_video": 30,
            "max_duration_minutes": 300,
            "max_resolution": "4k",
            "monthly_credits": 500,
            "watermark": False,
        },
    ),
}


def get_plan_limits(plan_name: str) -> Dict[str, Any]:
    plan = PLANS.get((plan_name or "free").lower(), PLANS["free"])
    return plan.limits
