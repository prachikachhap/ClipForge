from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_owned_project
from app.core.security import get_current_user
from app.db.session import get_db
from app.models import Export, MediaAsset, ProcessingJob, Project, User
from app.schemas.schemas import (
    DashboardStats,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
)

router = APIRouter(prefix="/api", tags=["projects"])


@router.get("/dashboard/stats", response_model=DashboardStats)
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardStats:
    total_projects = db.scalar(
        select(func.count(Project.id)).where(Project.user_id == current_user.id)
    ) or 0

    total_media = db.scalar(
        select(func.count(MediaAsset.id))
        .join(Project, MediaAsset.project_id == Project.id)
        .where(Project.user_id == current_user.id)
    ) or 0

    completed_exports = db.scalar(
        select(func.count(Export.id))
        .join(Project, Export.project_id == Project.id)
        .where(Project.user_id == current_user.id, Export.status == "completed")
    ) or 0

    processing_jobs = db.scalar(
        select(func.count(ProcessingJob.id))
        .join(Project, ProcessingJob.project_id == Project.id)
        .where(
            Project.user_id == current_user.id,
            ProcessingJob.status.in_(["pending", "processing"]),
        )
    ) or 0

    recent = db.scalars(
        select(Project)
        .where(Project.user_id == current_user.id)
        .order_by(Project.updated_at.desc())
        .limit(5)
    ).all()

    return DashboardStats(
        total_projects=total_projects,
        total_media=total_media,
        completed_exports=completed_exports,
        processing_jobs=processing_jobs,
        recent_projects=[ProjectRead.model_validate(p) for p in recent],
    )


@router.get("/projects", response_model=list[ProjectRead])
def list_projects(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ProjectRead]:
    projects = db.scalars(
        select(Project)
        .where(Project.user_id == current_user.id)
        .order_by(Project.updated_at.desc())
    ).all()
    return [ProjectRead.model_validate(p) for p in projects]


@router.post("/projects", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ProjectRead:
    project = Project(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return ProjectRead.model_validate(project)


@router.get("/projects/{project_id}", response_model=ProjectRead)
def get_project(project: Project = Depends(get_owned_project)) -> ProjectRead:
    return ProjectRead.model_validate(project)


@router.patch("/projects/{project_id}", response_model=ProjectRead)
def update_project(
    payload: ProjectUpdate,
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> ProjectRead:
    if payload.name is not None:
        project.name = payload.name.strip()
    if payload.description is not None:
        project.description = payload.description
    db.commit()
    db.refresh(project)
    return ProjectRead.model_validate(project)


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> None:
    db.delete(project)
    db.commit()
