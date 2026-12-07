"""ClipForge AI - Pydantic Schemas"""
from pydantic import BaseModel, Field, computed_field
from typing import Literal, Optional, List
from datetime import datetime
from enum import Enum


# === Enums ===
class ProcessingStatus(str, Enum):
    PENDING = "pending"
    UPLOADING = "uploading"
    DOWNLOADING = "downloading"
    EXTRACTING_AUDIO = "extracting_audio"
    TRANSCRIBING = "transcribing"
    ANALYZING = "analyzing"
    GENERATING_CLIPS = "generating_clips"
    RENDERING = "rendering"
    COMPLETED = "completed"
    FAILED = "failed"


class ClipCategory(str, Enum):
    THRILLING = "thrilling"
    FUNNY = "funny"
    EMOTIONAL = "emotional"
    SURPRISING = "surprising"
    INFORMATIVE = "informative"
    POWERFUL = "powerful"
    HOOK = "hook"


class EditingPreset(str, Enum):
    PODCAST = "podcast"
    GAMING = "gaming"
    MOTIVATIONAL = "motivational"
    CINEMATIC = "cinematic"
    FUNNY = "funny"
    EDUCATIONAL = "educational"


class AspectRatio(str, Enum):
    VERTICAL = "9:16"
    SQUARE = "1:1"
    HORIZONTAL = "16:9"


class CaptionTemplate(str, Enum):
    KARAOKE = "karaoke"
    BOLD_POP = "bold_pop"
    HORMOZI = "hormozi"
    NEON_GLOW = "neon_glow"
    CINEMATIC_SERIF = "cinematic_serif"
    MINIMAL = "minimal"
    BOXED = "boxed"
    TYPEWRITER = "typewriter"


# === Auth ===
class UserAuth(BaseModel):
    email: str
    password: str
    full_name: Optional[str] = None


class UserProfile(BaseModel):
    id: str
    email: str
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None
    plan: str = "free"
    role: str = "user"
    status: str = "active"
    credits: int = 10
    videos_processed: int = 0
    clips_generated: int = 0
    login_count: int = 0
    last_login_at: Optional[datetime] = None
    last_active_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    @computed_field
    @property
    def credits_remaining(self) -> int:
        return self.credits


class AdminUserUpdateRequest(BaseModel):
    status: Optional[str] = None
    role: Optional[str] = None
    plan: Optional[str] = None
    credits_delta: Optional[int] = None
    full_name: Optional[str] = None


class UserProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str


class PlanUpgradeRequest(BaseModel):
    plan: str
    billing_cycle: str = "monthly"


# === Video / Project ===
class VideoUploadResponse(BaseModel):
    id: Optional[str] = None
    project_id: str
    filename: str
    file_size: int
    duration: Optional[float] = None
    resolution: Optional[str] = None
    status: ProcessingStatus = ProcessingStatus.PENDING


class YouTubeURLRequest(BaseModel):
    url: str
    title: Optional[str] = None
    max_duration_minutes: Optional[int] = Field(default=None, ge=1)
    generation: Optional[dict] = None
    is_live: bool = False
    subtitle_language: str = "en"


class ProjectCreate(BaseModel):
    title: str
    source_type: str = "upload"
    youtube_url: Optional[str] = None


class ProjectResponse(BaseModel):
    id: str
    user_id: str
    title: str
    source_type: str
    source_url: Optional[str] = None
    video_path: Optional[str] = None
    duration: Optional[float] = None
    resolution: Optional[str] = None
    status: ProcessingStatus
    progress: float = 0.0
    current_step: str = ""
    message: str = ""
    clips_count: int = 0
    clips_ready: int = 0
    is_live: bool = False
    first_clip_ready_ms: Optional[float] = None
    perf_summary: Optional[dict] = None
    created_at: datetime
    updated_at: Optional[datetime] = None


class ProjectListResponse(BaseModel):
    projects: List[ProjectResponse]
    total: int


# === Transcription ===
class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    confidence: float = 0.0
    words: Optional[List[dict]] = None


class TranscriptResponse(BaseModel):
    project_id: str
    language: str
    segments: List[TranscriptSegment]
    full_text: str


# === Clip ===
class ClipCandidate(BaseModel):
    start_time: float
    end_time: float
    duration: float
    title: str
    description: str
    category: ClipCategory
    engagement_score: float = Field(ge=0, le=100)
    hook_strength: float = Field(ge=0, le=10)
    emotional_intensity: float = Field(ge=0, le=10)
    curiosity: float = Field(default=0.0, ge=0, le=10)
    story_completeness: float = Field(default=0.0, ge=0, le=10)
    visual_engagement: float = Field(default=0.0, ge=0, le=10)
    shareability: float = Field(default=0.0, ge=0, le=10)
    surprise_factor: float = Field(default=0.0, ge=0, le=10)
    information_value: float = Field(default=0.0, ge=0, le=10)
    transcript_excerpt: str
    reasoning: str


ExportPreset = Literal["custom", "youtube_shorts", "instagram_reels"]
ReviewStatus = Literal["pending", "approved", "rejected"]


class ClipGenerateRequest(BaseModel):
    project_id: str
    max_clips: int = 5
    min_duration: int = 15
    max_duration: int = 60
    pre_roll_seconds: float = Field(default=0.2, ge=0, le=3)
    post_roll_seconds: float = Field(default=0.35, ge=0, le=3)
    export_preset: ExportPreset = "custom"
    background_music: bool = False
    categories: Optional[List[ClipCategory]] = None
    preset: EditingPreset = EditingPreset.PODCAST
    aspect_ratio: AspectRatio = AspectRatio.VERTICAL
    caption_template: CaptionTemplate = CaptionTemplate.KARAOKE
    subtitle_font_size: int = Field(default=44, ge=20, le=84)
    subtitle_font: str = "auto"
    subtitle_text_color: Optional[str] = None
    subtitle_highlight_color: Optional[str] = None
    subtitle_bg_color: Optional[str] = None
    subtitle_outline: str = "auto"
    subtitle_position: str = "bottom"
    subtitle_animation: str = "auto"
    subtitle_word_highlight: bool = True
    subtitle_language: str = "en"
    add_captions: bool = True
    add_zoom: bool = True
    remove_silence: bool = False
    normalize_audio: bool = True
    delete_source_after_clipping: Optional[bool] = None


class ClipResponse(BaseModel):
    id: str
    project_id: str
    title: str
    description: str
    category: ClipCategory
    start_time: float
    end_time: float
    duration: float
    engagement_score: float
    hook_strength: float = 0.0
    emotional_intensity: float = 0.0
    curiosity: float = 0.0
    story_completeness: float = 0.0
    visual_engagement: float = 0.0
    shareability: float = 0.0
    surprise_factor: float = 0.0
    information_value: float = 0.0
    reasoning: str = ""
    transcript_excerpt: str = ""
    quality_report: Optional[dict] = None
    editorial: Optional[dict] = None
    candidate_moments: Optional[List[dict]] = None
    preset: EditingPreset
    aspect_ratio: AspectRatio
    caption_template: CaptionTemplate = CaptionTemplate.KARAOKE
    subtitle_font_size: int = 44
    subtitle_font: str = "auto"
    subtitle_text_color: Optional[str] = None
    subtitle_highlight_color: Optional[str] = None
    subtitle_bg_color: Optional[str] = None
    subtitle_outline: str = "auto"
    subtitle_position: str = "bottom"
    subtitle_animation: str = "auto"
    subtitle_word_highlight: bool = True
    subtitle_language: str = "en"
    detected_language: Optional[str] = None
    subtitle_cues: Optional[List[dict]] = None
    has_captions: bool = False
    add_zoom: bool = True
    remove_silence: bool = False
    normalize_audio: bool = True
    delete_source_after_clipping: Optional[bool] = None
    speaker_x_norm: float = 0.5
    crop_y_norm: float = 0.38
    crop_zoom: float = 1.0
    crop_mode: str = "auto"
    crop_keyframes: Optional[List[dict]] = None
    source_video_url: Optional[str] = None
    source_resolution: Optional[str] = None
    video_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    status: ProcessingStatus
    created_at: datetime


class ClipUpdateRequest(BaseModel):
    force_render: bool = False
    export_preset: Optional[ExportPreset] = None
    review_status: Optional[ReviewStatus] = None
    hook_text: Optional[str] = Field(default=None, max_length=180)
    caption_edits: Optional[dict[str, str]] = None
    background_music: Optional[bool] = None
    title: Optional[str] = None
    start_time: Optional[float] = None
    end_time: Optional[float] = None
    preset: Optional[EditingPreset] = None
    aspect_ratio: Optional[AspectRatio] = None
    caption_template: Optional[CaptionTemplate] = None
    subtitle_font_size: Optional[int] = Field(default=None, ge=20, le=84)
    subtitle_font: Optional[str] = None
    subtitle_text_color: Optional[str] = None
    subtitle_highlight_color: Optional[str] = None
    subtitle_bg_color: Optional[str] = None
    subtitle_outline: Optional[str] = None
    subtitle_position: Optional[str] = None
    subtitle_animation: Optional[str] = None
    subtitle_word_highlight: Optional[bool] = None
    subtitle_language: Optional[str] = None
    add_captions: Optional[bool] = None
    add_zoom: Optional[bool] = None
    remove_silence: Optional[bool] = None
    normalize_audio: Optional[bool] = None
    speaker_x_norm: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    crop_y_norm: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    crop_zoom: Optional[float] = Field(default=None, ge=1.0, le=2.5)
    crop_mode: Optional[str] = None


class ClipListResponse(BaseModel):
    clips: List[ClipResponse]
    total: int


# === Processing ===
class ProcessingStatusResponse(BaseModel):
    project_id: str
    status: ProcessingStatus
    progress: float = 0.0
    current_step: str = ""
    message: str = ""
    error: Optional[str] = None
    clips_ready: int = 0
    is_live: bool = False
    first_clip_ready_ms: Optional[float] = None
    perf_summary: Optional[dict] = None


# === Dashboard ===
class DashboardStats(BaseModel):
    total_videos: int = 0
    total_clips: int = 0
    credits_remaining: int = 10
    plan: str = "free"
    recent_projects: List[ProjectResponse] = []


# === Pricing ===
class PlanInfo(BaseModel):
    name: str
    price: float
    features: List[str]
    limits: dict
