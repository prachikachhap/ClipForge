import logging
from pathlib import Path
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.orm import joinedload

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import (
    Clip,
    EditingConfiguration,
    Export,
    MediaAsset,
    ProcessingJob,
    Scene,
    Transcript,
)
from app.services.ffmpeg_service import (
    concatenate_clips,
    extract_audio,
    generate_thumbnail,
    probe_media,
    render_clip_segment,
)
from app.services.ollama_service import suggest_interesting_clips
from app.services.scene_service import detect_video_scenes
from app.services.whisper_service import transcribe_audio
from app.worker.celery_app import celery_app

logger = logging.getLogger(__name__)


def _update_job(
    db,
    job: ProcessingJob,
    status: str,
    progress: int,
    error_message: str | None = None,
) -> None:
    job.status = status
    job.progress = progress
    job.error_message = error_message
    db.commit()


@celery_app.task(bind=True, max_retries=2, default_retry_delay=5)
def extract_metadata_task(self, media_id: str, job_id: str) -> dict:
    db = SessionLocal()
    settings = get_settings()
    try:
        media = db.get(MediaAsset, UUID(media_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if not media or not job:
            return {"status": "missing"}

        _update_job(db, job, "processing", 15)
        info = probe_media(media.storage_path)
        _update_job(db, job, "processing", 60)

        thumb_path = settings.storage_path / "thumbnails" / f"{media.id}.jpg"
        seek_t = min(1.0, (info["duration"] or 0.0) * 0.25)
        generate_thumbnail(media.storage_path, thumb_path, timestamp=seek_t)

        media.duration = info["duration"]
        media.width = info["width"]
        media.height = info["height"]
        media.frame_rate = info["frame_rate"]
        media.codec = info["codec"]
        media.audio_codec = info["audio_codec"]
        media.thumbnail_path = str(thumb_path)
        media.status = "ready"
        media.error_message = None

        _update_job(db, job, "completed", 100)
        return {"status": "completed", "media_id": media_id}
    except Exception as exc:
        logger.exception("Metadata extraction failed for media %s", media_id)
        db.rollback()
        media = db.get(MediaAsset, UUID(media_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if media:
            media.status = "failed"
            media.error_message = str(exc)
        if job:
            _update_job(db, job, "failed", 0, str(exc))
        raise
    finally:
        db.close()


@celery_app.task(bind=True, max_retries=1, default_retry_delay=10)
def transcribe_media_task(self, media_id: str, job_id: str) -> dict:
    db = SessionLocal()
    settings = get_settings()
    try:
        media = db.get(MediaAsset, UUID(media_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if not media or not job:
            return {"status": "missing"}

        _update_job(db, job, "processing", 10)

        audio_path = settings.storage_path / "audio" / f"{media.id}.wav"
        if not audio_path.exists():
            extract_audio(media.storage_path, audio_path)
            media.audio_path = str(audio_path)
            db.commit()

        _update_job(db, job, "processing", 35)
        language, segments = transcribe_audio(audio_path)
        _update_job(db, job, "processing", 85)

        existing = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
        if existing:
            existing.language = language
            existing.segments = segments
        else:
            db.add(Transcript(media_id=media.id, language=language, segments=segments))

        db.commit()
        _update_job(db, job, "completed", 100)
        return {"status": "completed", "segment_count": len(segments)}
    except Exception as exc:
        logger.exception("Transcription failed for media %s", media_id)
        db.rollback()
        job = db.get(ProcessingJob, UUID(job_id))
        if job:
            _update_job(db, job, "failed", 0, str(exc))
        raise
    finally:
        db.close()


@celery_app.task(bind=True, max_retries=1, default_retry_delay=10)
def detect_scenes_task(self, media_id: str, job_id: str) -> dict:
    db = SessionLocal()
    try:
        media = db.get(MediaAsset, UUID(media_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if not media or not job:
            return {"status": "missing"}

        _update_job(db, job, "processing", 20)
        detected = detect_video_scenes(media.storage_path)
        _update_job(db, job, "processing", 80)

        db.execute(delete(Scene).where(Scene.media_id == media.id))
        for item in detected:
            db.add(
                Scene(
                    media_id=media.id,
                    start_time=item["start_time"],
                    end_time=item["end_time"],
                    scene_metadata=item["metadata"],
                )
            )
        db.commit()
        _update_job(db, job, "completed", 100)
        return {"status": "completed", "scene_count": len(detected)}
    except Exception as exc:
        logger.exception("Scene detection failed for media %s", media_id)
        db.rollback()
        job = db.get(ProcessingJob, UUID(job_id))
        if job:
            _update_job(db, job, "failed", 0, str(exc))
        raise
    finally:
        db.close()


@celery_app.task(bind=True, max_retries=0)
def suggest_clips_task(self, media_id: str, job_id: str) -> dict:
    db = SessionLocal()
    try:
        media = db.get(MediaAsset, UUID(media_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if not media or not job:
            return {"status": "missing"}

        _update_job(db, job, "processing", 15)
        transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
        if not transcript or not transcript.segments:
            raise ValueError("Transcript not found. Please run transcription first.")

        scenes = db.scalars(
            select(Scene).where(Scene.media_id == media.id).order_by(Scene.start_time.asc())
        ).all()
        scene_dicts = [
            {"start_time": s.start_time, "end_time": s.end_time}
            for s in scenes
        ]

        _update_job(db, job, "processing", 40)
        suggestions = suggest_interesting_clips(
            segments=transcript.segments,
            scenes=scene_dicts,
            video_duration=media.duration or 60.0,
        )
        _update_job(db, job, "processing", 85)

        max_pos = db.scalar(
            select(func.coalesce(func.max(Clip.timeline_position), -1)).where(
                Clip.project_id == media.project_id
            )
        )
        next_pos = int(max_pos if max_pos is not None else -1) + 1

        for idx, item in enumerate(suggestions):
            clip = Clip(
                project_id=media.project_id,
                media_id=media.id,
                title=item["title"],
                description=item["description"],
                reason=item["reason"],
                hook=item["hook"],
                source_start=item["start_time"],
                source_end=item["end_time"],
                timeline_position=next_pos + idx,
                is_ai_suggested=True,
                status="ready",
            )
            db.add(clip)
            db.flush()
            db.add(EditingConfiguration(clip_id=clip.id))

        db.commit()
        _update_job(db, job, "completed", 100)
        return {"status": "completed", "clip_count": len(suggestions)}
    except Exception as exc:
        logger.exception("AI clip suggestion failed for media %s", media_id)
        db.rollback()
        job = db.get(ProcessingJob, UUID(job_id))
        if job:
            _update_job(db, job, "failed", 0, str(exc))
        return {"status": "failed", "error": str(exc)}
    finally:
        db.close()


@celery_app.task(bind=True, max_retries=0)
def render_export_task(self, export_id: str, job_id: str) -> dict:
    db = SessionLocal()
    settings = get_settings()
    temp_files: list[Path] = []
    try:
        export = db.get(Export, UUID(export_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if not export or not job:
            return {"status": "missing"}

        export.status = "processing"
        _update_job(db, job, "processing", 10)

        if export.clip_id:
            clips = db.scalars(
                select(Clip)
                .options(joinedload(Clip.editing_config))
                .where(Clip.id == export.clip_id)
            ).all()
        else:
            clips = db.scalars(
                select(Clip)
                .options(joinedload(Clip.editing_config))
                .where(Clip.project_id == export.project_id)
                .order_by(Clip.timeline_position.asc(), Clip.created_at.asc())
            ).all()

        if not clips:
            raise ValueError("No clips available to render")

        exports_dir = settings.storage_path / "exports"
        exports_dir.mkdir(parents=True, exist_ok=True)
        final_path = exports_dir / f"{export.id}.{export.format}"

        total = len(clips)
        rendered_parts: list[str] = []
        resolution = "source"

        for idx, clip in enumerate(clips):
            media = db.get(MediaAsset, clip.media_id)
            if not media or not Path(media.storage_path).exists():
                raise FileNotFoundError(f"Source media missing for clip '{clip.title}'")

            transcript = db.scalar(select(Transcript).where(Transcript.media_id == media.id))
            segments = transcript.segments if transcript else []

            cfg = clip.editing_config
            aspect_ratio = export.aspect_ratio or (cfg.aspect_ratio if cfg else "9:16")
            caption_enabled = cfg.caption_enabled if cfg else False
            caption_style = cfg.caption_style if cfg else {}
            crop_cfg = cfg.crop_configuration if cfg else {}
            has_audio = bool(media.audio_codec)

            part_path = exports_dir / f"{export.id}_part_{idx}.mp4"
            temp_files.append(part_path)

            _, resolution = render_clip_segment(
                source_path=media.storage_path,
                output_path=part_path,
                source_start=clip.source_start,
                source_end=clip.source_end,
                aspect_ratio=aspect_ratio,
                crop_config=crop_cfg,
                caption_enabled=caption_enabled,
                caption_style=caption_style,
                transcript_segments=segments,
                has_audio=has_audio,
                configuration_json=cfg.configuration_json if cfg else None,
            )
            rendered_parts.append(str(part_path))
            progress = 15 + int(((idx + 1) / total) * 70)
            _update_job(db, job, "processing", progress)

        concatenate_clips(rendered_parts, final_path)
        out_info = probe_media(final_path)

        export.file_path = str(final_path)
        export.duration = out_info["duration"]
        export.resolution = (
            f"{out_info['width']}x{out_info['height']}"
            if out_info.get("width") and out_info.get("height")
            else resolution
        )
        export.file_size = final_path.stat().st_size
        export.status = "completed"
        export.error_message = None
        db.commit()

        _update_job(db, job, "completed", 100)
        return {"status": "completed", "export_id": export_id}
    except Exception as exc:
        logger.exception("Export rendering failed for export %s", export_id)
        db.rollback()
        export = db.get(Export, UUID(export_id))
        job = db.get(ProcessingJob, UUID(job_id))
        if export:
            export.status = "failed"
            export.error_message = str(exc)
            db.commit()
        if job:
            _update_job(db, job, "failed", 0, str(exc))
        return {"status": "failed", "error": str(exc)}
    finally:
        for tmp in temp_files:
            if tmp.exists() and str(tmp) != str(exports_dir / f"{export_id}.mp4" if 'exports_dir' in locals() else ""):
                tmp.unlink(missing_ok=True)
        db.close()
