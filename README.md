# ClipForge — AI-Assisted Video Editing & Repurposing Platform

ClipForge is a local-first, AI-assisted video editing workstation that transforms long-form videos into short, captioned vertical/horizontal/square clips for YouTube Shorts, Instagram Reels, and TikTok.

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Backend:** Python, FastAPI, SQLAlchemy 2.0, Alembic
- **Database:** PostgreSQL (with JSONB for flexible editing/caption/crop configs)
- **Background Workers:** Celery + RabbitMQ
- **Media & AI:** FFmpeg/FFprobe, `faster-whisper`, `PySceneDetect`, `Ollama`
- **Reverse Proxy:** NGINX

---

## Quick Start (Docker Compose)

### 1. Configure Environment

```bash
cp .env.example .env
```

Review `.env` and update `SECRET_KEY` or model settings if desired.

### 2. Start All Services

```bash
docker compose up --build -d
```

This starts PostgreSQL, RabbitMQ, Ollama, the FastAPI backend (running `alembic upgrade head` automatically), the Celery worker, the React frontend, and NGINX on port `8080` (configurable via `NGINX_PORT`).

Open **http://localhost:8080** in your browser.

### 3. Download Local Ollama Model (Required for AI Clip Suggestions & Natural-Language Editing)

```bash
docker compose exec ollama ollama pull llama3.2
```

> **Note:** `faster-whisper` (`base` model by default) downloads automatically on first transcription job and is cached in the `whisper_cache` Docker volume.

---

## Database Migrations

Migrations run automatically on backend container startup. To run or create migrations manually:

```bash
# Apply migrations
docker compose exec backend alembic upgrade head

# Create a new migration
docker compose exec backend alembic revision --autogenerate -m "describe change"
```

---

## Local Development (Without Docker for Backend/Frontend)

### Backend

```bash
cd backend
python -m venv .venv
# Activate .venv, then:
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Start the Celery worker in a separate terminal:

```bash
cd backend
celery -A app.worker.celery_app worker --loglevel=info
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

---

## Running Tests

### Backend

```bash
cd backend
pytest -v
```

### Frontend

```bash
cd frontend
npm run build
npm test
```

---

## Troubleshooting

- **Ollama shows "Unavailable" in Settings:**
  Ensure the `ollama` container is running (`docker compose ps`) and that you have pulled the configured model (`docker compose exec ollama ollama pull llama3.2`). Manual clipping, transcription, scene detection, and MP4 export still work without Ollama.
- **Large video upload fails with 413:**
  Check `MAX_UPLOAD_SIZE_MB` in `.env` and `client_max_body_size` in `nginx/nginx.conf` (default `2048M`).
- **Transcription takes a long time on CPU:**
  Set `WHISPER_MODEL_SIZE=tiny` or `small` in `.env` and restart the `worker` service (`docker compose restart worker`).
