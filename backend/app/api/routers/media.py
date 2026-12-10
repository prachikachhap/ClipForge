import mimetypes
import os
import shutil
import uuid
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_owned_media, get_owned_project
from app.core.config import get_settings
from app.core.security import get_current_user, get_current_user_flexible
from app.db.session import get_db
from app.models import MediaAsset, ProcessingJob, Project, Scene, Transcript, User
from app.services.ffmpeg_service import generate_filmstrip
from app.schemas.schemas import (
    MediaAssetRead,
    ProcessingJobRead,
    SceneRead,
    TranscriptRead,
    TranscriptUpdate,
)

router = APIRouter(prefix="/api", tags=["media"])

ALLOWED_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}


def _serialize_media(media: MediaAsset, db: Session) -> MediaAssetRead:
    has_transcript = (
        db.scalar(select(func.count(Transcript.id)).where(Transcript.media_id == media.id)) or 0
    ) > 0
    scene_count = (
        db.scalar(select(func.count(Scene.id)).where(Scene.media_id == media.id)) or 0
    )
    return MediaAssetRead(
        id=media.id,
        project_id=media.project_id,
        original_filename=media.original_filename,
        duration=media.duration,
        width=media.width,
        height=media.height,
        frame_rate=media.frame_rate,
        codec=media.codec,
        audio_codec=media.audio_codec,
        file_size=media.file_size,
        status=media.status,
        error_message=media.error_message,
        has_thumbnail=bool(media.thumbnail_path and Path(media.thumbnail_path).exists()),
        has_transcript=has_transcript,
        scene_count=scene_count,
        created_at=media.created_at,
    )


@router.get("/media-library", response_model=list[MediaAssetRead])
def list_all_user_media(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[MediaAssetRead]:
    items = db.scalars(
        select(MediaAsset)
        .join(Project, MediaAsset.project_id == Project.id)
        .where(Project.user_id == current_user.id)
        .order_by(MediaAsset.created_at.desc())
    ).all()
    return [_serialize_media(m, db) for m in items]


@router.get("/projects/{project_id}/media", response_model=list[MediaAssetRead])
def list_project_media(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> list[MediaAssetRead]:
    items = db.scalars(
        select(MediaAsset)
        .where(MediaAsset.project_id == project.id)
        .order_by(MediaAsset.created_at.desc())
    ).all()
    return [_serialize_media(m, db) for m in items]


def _save_uploaded_video(file: UploadFile, media_id: uuid.UUID) -> tuple[str, Path, int]:
    settings = get_settings()
    original_name = Path(file.filename or "video.mp4").name
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    media_dir = settings.storage_path / "media"
    media_dir.mkdir(parents=True, exist_ok=True)
    safe_filename = f"{media_id}_{uuid.uuid4().hex[:8]}{ext}"
    dest_path = (media_dir / safe_filename).resolve()

    if media_dir.resolve() not in dest_path.parents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename")

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    total_size = 0
    try:
        with open(dest_path, "wb") as out_file:
            while chunk := file.file.read(1024 * 1024):
                total_size += len(chunk)
                if total_size > max_bytes:
                    out_file.close()
                    dest_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File exceeds maximum size of {settings.MAX_UPLOAD_SIZE_MB} MB",
                    )
                out_file.write(chunk)
    finally:
        file.file.close()

    if total_size == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty")

    return original_name, dest_path, total_size


@router.post(
    "/projects/{project_id}/media",
    response_model=dict,
    status_code=status.HTTP_201_CREATED,
)
def upload_media(
    project: Project = Depends(get_owned_project),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    media_id = uuid.uuid4()
    original_name, dest_path, total_size = _save_uploaded_video(file, media_id)

    media = MediaAsset(
        id=media_id,
        project_id=project.id,
        original_filename=original_name,
        storage_path=str(dest_path),
        file_size=total_size,
        status="processing",
    )
    db.add(media)

    job = ProcessingJob(
        project_id=project.id,
        media_id=media.id,
        job_type="metadata_extraction",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(media)
    db.refresh(job)

    from app.worker.tasks import extract_metadata_task

    task = extract_metadata_task.delay(str(media.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()

    return {
        "media": _serialize_media(media, db),
        "job": ProcessingJobRead.model_validate(job),
    }


@router.put("/media/{media_id}/replace", response_model=dict)
def replace_media_file(
    media: MediaAsset = Depends(get_owned_media),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    original_name, dest_path, total_size = _save_uploaded_video(file, media.id)

    # Clean up previous media artifacts on disk and stale transcript/scenes
    for old_path in (media.storage_path, media.thumbnail_path, media.audio_path):
        if old_path and old_path != str(dest_path):
            Path(old_path).unlink(missing_ok=True)
    strip_path = get_settings().storage_path / "thumbnails" / f"{media.id}_strip.jpg"
    strip_path.unlink(missing_ok=True)

    db.execute(delete(Transcript).where(Transcript.media_id == media.id))
    db.execute(delete(Scene).where(Scene.media_id == media.id))

    media.original_filename = original_name
    media.storage_path = str(dest_path)
    media.thumbnail_path = None
    media.audio_path = None
    media.duration = None
    media.width = None
    media.height = None
    media.frame_rate = None
    media.codec = None
    media.audio_codec = None
    media.file_size = total_size
    media.status = "processing"
    media.error_message = None

    job = ProcessingJob(
        project_id=media.project_id,
        media_id=media.id,
        job_type="metadata_extraction",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(media)
    db.refresh(job)

    from app.worker.tasks import extract_metadata_task

    task = extract_metadata_task.delay(str(media.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()

    return {
        "media": _serialize_media(media, db),
        "job": ProcessingJobRead.model_validate(job),
    }


@router.get("/media/{media_id}", response_model=MediaAssetRead)
def get_media(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> MediaAssetRead:
    return _serialize_media(media, db)


@router.get("/media/{media_id}/stream")
def stream_media(
    media_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    media = db.get(MediaAsset, media_id)
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    project = db.get(Project, media.project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")

    file_path = Path(media.storage_path)
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file missing on disk")

    file_size = file_path.stat().st_size
    content_type, _ = mimetypes.guess_type(str(file_path))
    content_type = content_type or "video/mp4"

    range_header = request.headers.get("range")
    if range_header:
        range_val = range_header.strip().lower().replace("bytes=", "")
        parts = range_val.split("-")
        start = int(parts[0]) if parts[0] else 0
        end = int(parts[1]) if len(parts) > 1 and parts[1] else file_size - 1
        end = min(end, file_size - 1)
        chunk_size = end - start + 1

        def iter_file():
            with open(file_path, "rb") as f:
                f.seek(start)
                remaining = chunk_size
                while remaining > 0:
                    read_len = min(1024 * 512, remaining)
                    data = f.read(read_len)
                    if not data:
                        break
                    remaining -= len(data)
                    yield data

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(chunk_size),
        }
        return StreamingResponse(iter_file(), status_code=206, media_type=content_type, headers=headers)

    return FileResponse(file_path, media_type=content_type, headers={"Accept-Ranges": "bytes"})


@router.get("/media/{media_id}/thumbnail")
def get_thumbnail(
    media_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    media = db.get(MediaAsset, media_id)
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    project = db.get(Project, media.project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")

    if not media.thumbnail_path or not Path(media.thumbnail_path).exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thumbnail not available")
    return FileResponse(media.thumbnail_path, media_type="image/jpeg")


@router.get("/media/{media_id}/filmstrip")
def get_filmstrip(
    media_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    media = db.get(MediaAsset, media_id)
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    project = db.get(Project, media.project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")

    video_path = Path(media.storage_path)
    if not video_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file missing")

    settings = get_settings()
    strip_path = settings.storage_path / "thumbnails" / f"{media.id}_strip.jpg"
    if not strip_path.exists():
        try:
            generate_filmstrip(video_path, strip_path, duration=media.duration or 10.0, frames=10)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to generate filmstrip: {exc}",
            ) from exc

    return FileResponse(strip_path, media_type="image/jpeg")


@router.get("/media/{media_id}/transcript", response_model=TranscriptRead)
def get_transcript(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> TranscriptRead:
    transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
    if not transcript:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcript not found")
    return TranscriptRead.model_validate(transcript)


@router.patch("/media/{media_id}/transcript", response_model=TranscriptRead)
def update_transcript(
    payload: TranscriptUpdate,
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> TranscriptRead:
    transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
    if not transcript:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcript not found")
    transcript.segments = [seg.model_dump() for seg in payload.segments]
    db.commit()
    db.refresh(transcript)
    return TranscriptRead.model_validate(transcript)


@router.get("/media/{media_id}/scenes", response_model=list[SceneRead])
def get_scenes(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> list[SceneRead]:
    scenes = db.scalars(
        select(Scene).where(Scene.media_id == media.id).order_by(Scene.start_time.asc())
    ).all()
    return [SceneRead.model_validate(s) for s in scenes]


@router.delete("/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_media(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> None:
    for path_str in (media.storage_path, media.thumbnail_path, media.audio_path):
        if path_str:
            Path(path_str).unlink(missing_ok=True)
    strip_path = get_settings().storage_path / "thumbnails" / f"{media.id}_strip.jpg"
    strip_path.unlink(missing_ok=True)
    db.delete(media)
    db.commit()
