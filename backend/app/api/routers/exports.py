from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_owned_export, get_owned_project
from app.core.security import get_current_user_flexible
from app.db.session import get_db
from app.models import Clip, Export, ProcessingJob, Project, User
from app.schemas.schemas import ExportCreate, ExportRead, ProcessingJobRead

router = APIRouter(prefix="/api", tags=["exports"])


@router.get("/projects/{project_id}/exports", response_model=list[ExportRead])
def list_exports(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> list[ExportRead]:
    exports = db.scalars(
        select(Export)
        .where(Export.project_id == project.id)
        .order_by(Export.created_at.desc())
    ).all()
    return [ExportRead.model_validate(e) for e in exports]


@router.post("/projects/{project_id}/exports", response_model=dict, status_code=status.HTTP_202_ACCEPTED)
def create_export(
    payload: ExportCreate,
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> dict:
    if payload.clip_id:
        clip = db.get(Clip, payload.clip_id)
        if not clip or clip.project_id != project.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clip not found in project")
    else:
        clips_count = len(
            db.scalars(select(Clip.id).where(Clip.project_id == project.id)).all()
        )
        if clips_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot export an empty timeline. Add at least one clip first.",
            )

    export = Export(
        project_id=project.id,
        clip_id=payload.clip_id,
        format=payload.format,
        aspect_ratio=payload.aspect_ratio,
        status="pending",
    )
    db.add(export)
    db.flush()

    job = ProcessingJob(
        project_id=project.id,
        export_id=export.id,
        job_type="video_rendering",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(export)
    db.refresh(job)

    from app.worker.tasks import render_export_task

    task = render_export_task.delay(str(export.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()
    db.refresh(job)

    return {
        "export": ExportRead.model_validate(export),
        "job": ProcessingJobRead.model_validate(job),
    }


@router.get("/exports/{export_id}", response_model=ExportRead)
def get_export(export: Export = Depends(get_owned_export)) -> ExportRead:
    return ExportRead.model_validate(export)


@router.get("/exports/{export_id}/download")
def download_export(
    export_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    export = db.get(Export, export_id)
    if not export:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export not found")
    project = db.get(Project, export.project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export not found")

    if export.status != "completed" or not export.file_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Export is not completed yet",
        )
    file_path = Path(export.file_path)
    if not file_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rendered export file not found on disk",
        )
    filename = f"clipforge_{export.id}.{export.format}"
    return FileResponse(
        path=file_path,
        media_type="video/mp4",
        filename=filename,
    )
