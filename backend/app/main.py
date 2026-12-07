"""ClipForge AI - FastAPI Application"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pathlib import Path

from app.core.config import settings
from app.api import router as api_router


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        version="1.0.0",
        description="AI-powered video clipping platform",
    )

    # CORS
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Static file serving for outputs
    output_path = Path(settings.OUTPUT_DIR)
    output_path.mkdir(parents=True, exist_ok=True)
    app.mount("/outputs", StaticFiles(directory=str(output_path)), name="outputs")

    upload_path = Path(settings.UPLOAD_DIR)
    upload_path.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=str(upload_path)), name="uploads")

    # API routes
    app.include_router(api_router, prefix="/api")

    @app.get("/health")
    async def health():
        ai_provider = None
        if settings.LLM_PROVIDER == "gemini" and settings.GOOGLE_API_KEY:
            ai_provider = "gemini"
        elif settings.OPENAI_API_KEY:
            ai_provider = "openai"

        return {
            "status": "healthy",
            "service": settings.APP_NAME,
            "ai_provider": ai_provider,
        }

    return app


app = create_app()
