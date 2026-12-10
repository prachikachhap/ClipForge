from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_owned_clip, get_owned_project
from app.db.session import get_db
from app.models import Clip, EditingConfiguration, MediaAsset, Project
from app.schemas.schemas import ClipCreate, ClipRead, ClipUpdate

router = APIRouter(prefix="/api", tags=["clips"])


@router.get("/projects/{project_id}/clips", response_model=list[ClipRead])
def list_clips(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> list[ClipRead]:
    clips = db.scalars(
        select(Clip)
        .options(joinedload(Clip.editing_config))
        .where(Clip.project_id == project.id)
        .order_by(Clip.timeline_position.asc(), Clip.created_at.asc())
    ).all()
    return [ClipRead.model_validate(c) for c in clips]


@router.post("/projects/{project_id}/clips", response_model=ClipRead, status_code=status.HTTP_201_CREATED)
def create_clip(
    payload: ClipCreate,
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> ClipRead:
    media = db.get(MediaAsset, payload.media_id)
    if not media or media.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Media asset not found in this project",
        )
    if media.duration is not None and payload.source_end > media.duration + 0.5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Clip end time ({payload.source_end}s) exceeds media duration ({media.duration:.2f}s)",
        )

    clip = Clip(
        project_id=project.id,
        media_id=media.id,
        title=payload.title.strip(),
        description=payload.description,
        reason=payload.reason,
        hook=payload.hook,
        source_start=payload.source_start,
        source_end=payload.source_end,
        timeline_position=payload.timeline_position,
        is_ai_suggested=False,
        status="ready",
    )
    db.add(clip)
    db.flush()

    config = EditingConfiguration(
        clip_id=clip.id,
        aspect_ratio=payload.aspect_ratio,
        caption_enabled=payload.caption_enabled,
    )
    db.add(config)
    db.commit()
    db.refresh(clip)
    return ClipRead.model_validate(clip)


@router.patch("/clips/{clip_id}", response_model=ClipRead)
def update_clip(
    payload: ClipUpdate,
    clip: Clip = Depends(get_owned_clip),
    db: Session = Depends(get_db),
) -> ClipRead:
    if payload.media_id is not None and payload.media_id != clip.media_id:
        new_media = db.get(MediaAsset, payload.media_id)
        if not new_media or new_media.project_id != clip.project_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Replacement media asset not found in this project",
            )
        clip.media_id = new_media.id
        media = new_media
    else:
        media = db.get(MediaAsset, clip.media_id)

    new_start = payload.source_start if payload.source_start is not None else clip.source_start
    new_end = payload.source_end if payload.source_end is not None else clip.source_end
    if new_end <= new_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="source_end must be greater than source_start",
        )
    if media and media.duration is not None and new_end > media.duration + 0.5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"source_end ({new_end}s) exceeds media duration ({media.duration:.2f}s)",
        )

    if payload.title is not None:
        clip.title = payload.title.strip()
    if payload.description is not None:
        clip.description = payload.description
    clip.source_start = new_start
    clip.source_end = new_end
    if payload.timeline_position is not None:
        clip.timeline_position = payload.timeline_position
    if payload.status is not None:
        clip.status = payload.status

    if payload.editing_config is not None:
        cfg = clip.editing_config
        if not cfg:
            cfg = EditingConfiguration(clip_id=clip.id)
            db.add(cfg)
            db.flush()
        ec = payload.editing_config
        if ec.aspect_ratio is not None:
            cfg.aspect_ratio = ec.aspect_ratio
        if ec.caption_enabled is not None:
            cfg.caption_enabled = ec.caption_enabled
        if ec.caption_style is not None:
            cfg.caption_style = ec.caption_style.model_dump()
        if ec.crop_configuration is not None:
            cfg.crop_configuration = ec.crop_configuration.model_dump()
        if ec.configuration_json is not None:
            cfg.configuration_json = ec.configuration_json

    db.commit()
    db.refresh(clip)
    return ClipRead.model_validate(clip)


@router.delete("/clips/{clip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_clip(
    clip: Clip = Depends(get_owned_clip),
    db: Session = Depends(get_db),
) -> None:
    db.delete(clip)
    db.commit()
