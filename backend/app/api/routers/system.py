import shutil

import httpx
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.schemas import SystemStatus

router = APIRouter(tags=["system"])


@router.get("/health")
def health(db: Session = Depends(get_db)) -> dict:
    db_status = "ok"
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        db_status = f"error: {exc}"
    return {"status": "ok" if db_status == "ok" else "degraded", "database": db_status}


@router.get("/api/system/status", response_model=SystemStatus)
def system_status(db: Session = Depends(get_db)) -> SystemStatus:
    settings = get_settings()
    db_status = "connected"
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        db_status = f"error: {exc}"

    ollama_available = False
    available_models: list[str] = []
    try:
        with httpx.Client(timeout=3.0) as client:
            resp = client.get(f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/tags")
            if resp.status_code == 200:
                ollama_available = True
                data = resp.json()
                available_models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
    except Exception:
        ollama_available = False

    ffmpeg_available = shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None

    return SystemStatus(
        status="ok" if db_status == "connected" else "degraded",
        database=db_status,
        ollama_available=ollama_available,
        ollama_url=settings.OLLAMA_BASE_URL,
        ollama_model=settings.OLLAMA_MODEL,
        available_models=available_models,
        whisper_model=settings.WHISPER_MODEL_SIZE,
        ffmpeg_available=ffmpeg_available,
        storage_dir=str(settings.storage_path),
    )
