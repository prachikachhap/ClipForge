from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_owned_job, get_owned_media, get_owned_project
from app.db.session import get_db
from app.models import MediaAsset, ProcessingJob, Project, Transcript
from app.schemas.schemas import ProcessingJobRead

router = APIRouter(prefix="/api", tags=["processing"])


@router.post("/media/{media_id}/transcribe", response_model=ProcessingJobRead, status_code=status.HTTP_202_ACCEPTED)
def trigger_transcription(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> ProcessingJobRead:
    job = ProcessingJob(
        project_id=media.project_id,
        media_id=media.id,
        job_type="transcription",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.worker.tasks import transcribe_media_task

    task = transcribe_media_task.delay(str(media.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()
    db.refresh(job)
    return ProcessingJobRead.model_validate(job)


@router.post("/media/{media_id}/detect-scenes", response_model=ProcessingJobRead, status_code=status.HTTP_202_ACCEPTED)
def trigger_scene_detection(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> ProcessingJobRead:
    job = ProcessingJob(
        project_id=media.project_id,
        media_id=media.id,
        job_type="scene_detection",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.worker.tasks import detect_scenes_task

    task = detect_scenes_task.delay(str(media.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()
    db.refresh(job)
    return ProcessingJobRead.model_validate(job)


@router.post("/media/{media_id}/suggest-clips", response_model=ProcessingJobRead, status_code=status.HTTP_202_ACCEPTED)
def trigger_clip_suggestions(
    media: MediaAsset = Depends(get_owned_media),
    db: Session = Depends(get_db),
) -> ProcessingJobRead:
    transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
    if not transcript or not transcript.segments:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Transcript is required before generating AI clip suggestions. Please transcribe the video first.",
        )

    job = ProcessingJob(
        project_id=media.project_id,
        media_id=media.id,
        job_type="ai_clip_analysis",
        status="pending",
        progress=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    from app.worker.tasks import suggest_clips_task

    task = suggest_clips_task.delay(str(media.id), str(job.id))
    job.celery_task_id = task.id
    db.commit()
    db.refresh(job)
    return ProcessingJobRead.model_validate(job)


@router.get("/jobs/{job_id}", response_model=ProcessingJobRead)
def get_job_status(job: ProcessingJob = Depends(get_owned_job)) -> ProcessingJobRead:
    return ProcessingJobRead.model_validate(job)


@router.get("/projects/{project_id}/jobs", response_model=list[ProcessingJobRead])
def list_project_jobs(
    project: Project = Depends(get_owned_project),
    db: Session = Depends(get_db),
) -> list[ProcessingJobRead]:
    jobs = db.scalars(
        select(ProcessingJob)
        .where(ProcessingJob.project_id == project.id)
        .order_by(ProcessingJob.created_at.desc())
        .limit(50)
    ).all()
    return [ProcessingJobRead.model_validate(j) for j in jobs]
