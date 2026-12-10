from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


# --- Auth ---
class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    full_name: str | None = Field(default=None, max_length=255)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    full_name: str | None
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


# --- Projects ---
class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    description: str | None
    created_at: datetime
    updated_at: datetime


class DashboardStats(BaseModel):
    total_projects: int
    total_media: int
    completed_exports: int
    processing_jobs: int
    recent_projects: list[ProjectRead]


# --- Transcript & Scenes ---
class TranscriptSegment(BaseModel):
    id: int
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str


class TranscriptRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    media_id: UUID
    language: str
    segments: list[TranscriptSegment]
    created_at: datetime
    updated_at: datetime


class TranscriptUpdate(BaseModel):
    segments: list[TranscriptSegment]


class SceneRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    media_id: UUID
    start_time: float
    end_time: float
    scene_metadata: dict[str, Any] = Field(default_factory=dict)


# --- Media ---
class MediaAssetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    original_filename: str
    duration: float | None
    width: int | None
    height: int | None
    frame_rate: float | None
    codec: str | None
    audio_codec: str | None
    file_size: int
    status: str
    error_message: str | None
    has_thumbnail: bool = False
    has_transcript: bool = False
    scene_count: int = 0
    created_at: datetime


# --- Editing Configuration & Clips ---
AspectRatio = Literal["original", "9:16", "16:9", "1:1"]


class CaptionStyle(BaseModel):
    font_size: int = Field(default=42, ge=14, le=120)
    text_color: str = Field(default="#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    bg_color: str = Field(default="#000000", pattern=r"^#[0-9A-Fa-f]{6}$")
    bg_opacity: float = Field(default=0.65, ge=0.0, le=1.0)
    outline_color: str = Field(default="#000000", pattern=r"^#[0-9A-Fa-f]{6}$")
    outline_width: int = Field(default=2, ge=0, le=10)
    position: Literal["bottom", "center", "top"] = "bottom"
    emphasis: Literal["normal", "bold", "uppercase"] = "bold"


class CropConfiguration(BaseModel):
    mode: Literal["center", "custom"] = "center"
    x_offset: float = Field(default=0.0, ge=-1.0, le=1.0)
    y_offset: float = Field(default=0.0, ge=-1.0, le=1.0)


class EditingConfigRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    clip_id: UUID
    aspect_ratio: str
    caption_enabled: bool
    caption_style: dict[str, Any]
    crop_configuration: dict[str, Any]
    configuration_json: dict[str, Any]


class EditingConfigUpdate(BaseModel):
    aspect_ratio: AspectRatio | None = None
    caption_enabled: bool | None = None
    caption_style: CaptionStyle | None = None
    crop_configuration: CropConfiguration | None = None
    configuration_json: dict[str, Any] | None = None


class ClipCreate(BaseModel):
    media_id: UUID
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    reason: str | None = None
    hook: str | None = None
    source_start: float = Field(ge=0)
    source_end: float = Field(gt=0)
    timeline_position: int = Field(default=0, ge=0)
    aspect_ratio: AspectRatio = "9:16"
    caption_enabled: bool = True

    @model_validator(mode="after")
    def validate_times(self) -> "ClipCreate":
        if self.source_end <= self.source_start:
            raise ValueError("source_end must be greater than source_start")
        return self


class ClipUpdate(BaseModel):
    media_id: UUID | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    source_start: float | None = Field(default=None, ge=0)
    source_end: float | None = Field(default=None, gt=0)
    timeline_position: int | None = Field(default=None, ge=0)
    status: str | None = None
    editing_config: EditingConfigUpdate | None = None


class ClipRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    media_id: UUID
    title: str
    description: str | None
    reason: str | None
    hook: str | None
    source_start: float
    source_end: float
    timeline_position: int
    is_ai_suggested: bool
    status: str
    editing_config: EditingConfigRead | None = None
    created_at: datetime
    updated_at: datetime


class TimelineClipEntry(BaseModel):
    clip_id: UUID
    source_start: float = Field(ge=0)
    source_end: float = Field(gt=0)
    timeline_position: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_times(self) -> "TimelineClipEntry":
        if self.source_end <= self.source_start:
            raise ValueError("source_end must be greater than source_start")
        return self


class TimelineUpdate(BaseModel):
    clips: list[TimelineClipEntry]


class TimelineRead(BaseModel):
    project_id: UUID
    clips: list[ClipRead]


class NaturalLanguageEditRequest(BaseModel):
    instruction: str = Field(min_length=2, max_length=500)


class NaturalLanguageEditResponse(BaseModel):
    clip: ClipRead
    applied_changes: dict[str, Any]
    summary: str


# --- Processing Jobs ---
class ProcessingJobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    media_id: UUID | None
    export_id: UUID | None
    job_type: str
    status: str
    progress: int
    error_message: str | None
    created_at: datetime
    updated_at: datetime


# --- Exports ---
class ExportCreate(BaseModel):
    clip_id: UUID | None = None
    aspect_ratio: AspectRatio = "9:16"
    format: Literal["mp4"] = "mp4"


class ExportRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    clip_id: UUID | None
    format: str
    resolution: str | None
    aspect_ratio: str
    duration: float | None
    file_size: int | None
    status: str
    error_message: str | None
    created_at: datetime


# --- System ---
class SystemStatus(BaseModel):
    status: str
    database: str
    ollama_available: bool
    ollama_url: str
    ollama_model: str
    available_models: list[str]
    whisper_model: str
    ffmpeg_available: bool
    storage_dir: str
