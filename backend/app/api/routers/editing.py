from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_owned_clip, get_owned_project
from app.db.session import get_db
from app.models import Clip, EditingConfiguration, MediaAsset, Project, Transcript
from app.schemas.schemas import (
    ClipRead,
    NaturalLanguageEditRequest,
    NaturalLanguageEditResponse,
    TimelineRead,
    TimelineUpdate,
)
from app.services.ollama_service import interpret_edit_instruction

router = APIRouter(prefix="/api", tags=["editing"])


@router.get("/projects/{project_id}/timeline", response_model=TimelineRead)
def get_timeline(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> TimelineRead:
    clips = db.scalars(
        select(Clip)
        .options(joinedload(Clip.editing_config))
        .where(Clip.project_id == project.id)
        .order_by(Clip.timeline_position.asc(), Clip.created_at.asc())
    ).all()
    return TimelineRead(
        project_id=project.id,
        clips=[ClipRead.model_validate(c) for c in clips],
    )


@router.put("/projects/{project_id}/timeline", response_model=TimelineRead)
def update_timeline(
    payload: TimelineUpdate,
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> TimelineRead:
    existing_clips = {
        c.id: c
        for c in db.scalars(
            select(Clip)
            .options(joinedload(Clip.editing_config))
            .where(Clip.project_id == project.id)
        ).all()
    }

    for entry in payload.clips:
        clip = existing_clips.get(entry.clip_id)
        if not clip:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Clip {entry.clip_id} not found in this project",
            )
        media = db.get(MediaAsset, clip.media_id)
        if media and media.duration is not None and entry.source_end > media.duration + 0.5:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Clip '{clip.title}' end time ({entry.source_end}s) exceeds media duration ({media.duration:.2f}s)",
            )
        clip.source_start = entry.source_start
        clip.source_end = entry.source_end
        clip.timeline_position = entry.timeline_position

    db.commit()

    updated = db.scalars(
        select(Clip)
        .options(joinedload(Clip.editing_config))
        .where(Clip.project_id == project.id)
        .order_by(Clip.timeline_position.asc(), Clip.created_at.asc())
    ).all()
    return TimelineRead(
        project_id=project.id,
        clips=[ClipRead.model_validate(c) for c in updated],
    )


@router.post("/clips/{clip_id}/edit-instruction", response_model=NaturalLanguageEditResponse)
def apply_natural_language_edit(
    payload: NaturalLanguageEditRequest,
    clip: Clip = Depends(get_owned_clip),
    db: Session = Depends(get_db),
) -> NaturalLanguageEditResponse:
    media = db.get(MediaAsset, clip.media_id)
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source media not found")

    transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
    segments = transcript.segments if transcript else []

    cfg = clip.editing_config
    if not cfg:
        cfg = EditingConfiguration(clip_id=clip.id)
        db.add(cfg)
        db.flush()

    try:
        instructions = interpret_edit_instruction(
            instruction=payload.instruction,
            source_start=clip.source_start,
            source_end=clip.source_end,
            media_duration=media.duration or 3600.0,
            aspect_ratio=cfg.aspect_ratio,
            caption_enabled=cfg.caption_enabled,
            transcript_segments=segments,
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    applied: dict = {}
    new_start = instructions.get("source_start", clip.source_start)
    new_end = instructions.get("source_end", clip.source_end)

    max_dur = media.duration if media.duration is not None else 36000.0
    new_start = max(0.0, float(new_start))
    new_end = min(float(max_dur), float(new_end))
    if new_end <= new_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Resulting clip timestamps are invalid (end must be greater than start).",
        )

    if new_start != clip.source_start:
        clip.source_start = round(new_start, 2)
        applied["source_start"] = clip.source_start
    if new_end != clip.source_end:
        clip.source_end = round(new_end, 2)
        applied["source_end"] = clip.source_end

    if "aspect_ratio" in instructions and instructions["aspect_ratio"] in ("original", "9:16", "16:9", "1:1"):
        cfg.aspect_ratio = instructions["aspect_ratio"]
        applied["aspect_ratio"] = cfg.aspect_ratio

    if "caption_enabled" in instructions and isinstance(instructions["caption_enabled"], bool):
        cfg.caption_enabled = instructions["caption_enabled"]
        applied["caption_enabled"] = cfg.caption_enabled

    if "title" in instructions and isinstance(instructions["title"], str) and instructions["title"].strip():
        clip.title = instructions["title"].strip()[:255]
        applied["title"] = clip.title

    db.commit()
    db.refresh(clip)

    summary = instructions.get("summary") or "Applied editing instruction."
    return NaturalLanguageEditResponse(
        clip=ClipRead.model_validate(clip),
        applied_changes=applied,
        summary=summary,
    )
