"""ClipForge AI - Core Configuration"""
import os
from pathlib import Path
from pydantic_settings import BaseSettings
from typing import List


def ensure_system_tools_in_path() -> None:
    """On Windows, refresh PATH with Machine/User registry entries so ffmpeg/ffprobe/yt-dlp are always found."""
    if os.name != "nt":
        return
    try:
        import winreg
        extra_paths: List[str] = []
        for root, subkey in (
            (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
            (winreg.HKEY_CURRENT_USER, r"Environment"),
        ):
            try:
                with winreg.OpenKey(root, subkey) as key:
                    val, _ = winreg.QueryValueEx(key, "Path")
                    if val:
                        extra_paths.extend(p for p in val.split(";") if p)
            except OSError:
                pass
        current = os.environ.get("PATH", "").split(";")
        merged = list(dict.fromkeys([p for p in current if p] + extra_paths))
        os.environ["PATH"] = ";".join(merged)
    except Exception:
        pass


ensure_system_tools_in_path()


class Settings(BaseSettings):
    # Server
    APP_NAME: str = "ClipForge AI"
    API_HOST: str = "0.0.0.0"
    API_PORT: int = 8000
    DEBUG: bool = True
    CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ]

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_KEY: str = ""
    SUPABASE_SERVICE_KEY: str = ""

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # LLM
    OPENAI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    LLM_PROVIDER: str = "gemini"  # "openai" or "gemini"
    LLM_MODEL: str = "gemini-2.0-flash"

    # Storage
    UPLOAD_DIR: str = "./uploads"
    OUTPUT_DIR: str = "./outputs"
    MAX_UPLOAD_SIZE_MB: int = 500

    # Whisper
    WHISPER_MODEL_SIZE: str = "tiny"
    WHISPER_DEVICE: str = "cpu"
    WHISPER_COMPUTE_TYPE: str = "int8"

    # Processing
    MAX_CLIP_DURATION: int = 60
    MIN_CLIP_DURATION: int = 15
    DEFAULT_CLIPS_COUNT: int = 5

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"

    @property
    def upload_path(self) -> Path:
        p = Path(self.UPLOAD_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def output_path(self) -> Path:
        p = Path(self.OUTPUT_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
