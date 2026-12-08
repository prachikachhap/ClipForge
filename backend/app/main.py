from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routers import (
    auth,
    clips,
    editing,
    exports,
    media,
    processing,
    projects,
    system,
)
from app.core.config import get_settings
from app.core.logging import setup_logging

settings = get_settings()
setup_logging(settings.LOG_LEVEL)

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Local-first AI-assisted video editing & repurposing platform",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router)
app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(media.router)
app.include_router(processing.router)
app.include_router(clips.router)
app.include_router(editing.router)
app.include_router(exports.router)
