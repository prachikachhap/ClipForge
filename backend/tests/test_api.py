from types import SimpleNamespace
from unittest.mock import patch

from app.models import MediaAsset, Project


def _register_and_login(client, email="creator@example.com", password="password123"):
    resp = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "full_name": "Test Creator"},
    )
    assert resp.status_code == 201
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_system_status(client):
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    sys_resp = client.get("/api/system/status")
    assert sys_resp.status_code == 200
    assert sys_resp.json()["database"] == "connected"


def test_auth_flow_and_isolation(client):
    headers = _register_and_login(client, "alice@example.com")
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "alice@example.com"

    # Duplicate registration blocked
    dup = client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "password": "password123"},
    )
    assert dup.status_code == 409

    # Login succeeds
    login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "password123"},
    )
    assert login.status_code == 200
    assert "access_token" in login.json()

    # Wrong password rejected
    bad = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "wrongpassword"},
    )
    assert bad.status_code == 401


def test_project_crud_and_ownership(client):
    h1 = _register_and_login(client, "u1@example.com")
    h2 = _register_and_login(client, "u2@example.com")

    created = client.post(
        "/api/projects",
        headers=h1,
        json={"name": "Podcast Ep 1", "description": "Highlight reel"},
    )
    assert created.status_code == 201
    pid = created.json()["id"]

    # User 2 cannot access User 1's project
    assert client.get(f"/api/projects/{pid}", headers=h2).status_code == 404

    # Rename
    patched = client.patch(
        f"/api/projects/{pid}",
        headers=h1,
        json={"name": "Podcast Ep 1 Updated"},
    )
    assert patched.status_code == 200
    assert patched.json()["name"] == "Podcast Ep 1 Updated"

    # Dashboard stats
    stats = client.get("/api/dashboard/stats", headers=h1)
    assert stats.status_code == 200
    assert stats.json()["total_projects"] == 1

    # Delete
    assert client.delete(f"/api/projects/{pid}", headers=h1).status_code == 204
    assert client.get(f"/api/projects/{pid}", headers=h1).status_code == 404


def test_media_upload_validation_and_dispatch(client):
    headers = _register_and_login(client, "media@example.com")
    pid = client.post("/api/projects", headers=headers, json={"name": "Media Test"}).json()["id"]

    # Reject unsupported file extension
    bad_upload = client.post(
        f"/api/projects/{pid}/media",
        headers=headers,
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert bad_upload.status_code == 400

    # Valid MP4 upload dispatches Celery task
    with patch("app.worker.tasks.extract_metadata_task.delay") as mock_delay:
        mock_delay.return_value = SimpleNamespace(id="celery-task-123")
        good_upload = client.post(
            f"/api/projects/{pid}/media",
            headers=headers,
            files={"file": ("sample.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")},
        )
    assert good_upload.status_code == 201
    data = good_upload.json()
    assert data["media"]["original_filename"] == "sample.mp4"
    assert data["job"]["job_type"] == "metadata_extraction"
    mock_delay.assert_called_once()


def test_clips_timeline_and_export_workflow(client, db_session):
    headers = _register_and_login(client, "editor@example.com")
    pid = client.post("/api/projects", headers=headers, json={"name": "Editor Test"}).json()["id"]

    # Seed a ready media asset directly in DB
    project = db_session.get(Project, __import__("uuid").UUID(pid))
    media = MediaAsset(
        project_id=project.id,
        original_filename="source.mp4",
        storage_path="/tmp/source.mp4",
        duration=120.0,
        width=1920,
        height=1080,
        file_size=1024000,
        status="ready",
    )
    db_session.add(media)
    db_session.commit()
    db_session.refresh(media)

    # Create clip
    clip_resp = client.post(
        f"/api/projects/{pid}/clips",
        headers=headers,
        json={
            "media_id": str(media.id),
            "title": "Opening Hook",
            "source_start": 5.0,
            "source_end": 25.0,
            "timeline_position": 0,
            "aspect_ratio": "9:16",
            "caption_enabled": True,
        },
    )
    assert clip_resp.status_code == 201
    clip_id = clip_resp.json()["id"]

    # Reject clip exceeding media duration
    bad_clip = client.post(
        f"/api/projects/{pid}/clips",
        headers=headers,
        json={
            "media_id": str(media.id),
            "title": "Too Long",
            "source_start": 100.0,
            "source_end": 150.0,
        },
    )
    assert bad_clip.status_code == 422

    # Save timeline update
    tl_resp = client.put(
        f"/api/projects/{pid}/timeline",
        headers=headers,
        json={
            "clips": [
                {
                    "clip_id": clip_id,
                    "source_start": 6.0,
                    "source_end": 24.0,
                    "timeline_position": 0,
                }
            ]
        },
    )
    assert tl_resp.status_code == 200
    assert tl_resp.json()["clips"][0]["source_start"] == 6.0

    # Export dispatches render task
    with patch("app.worker.tasks.render_export_task.delay") as mock_render:
        mock_render.return_value = SimpleNamespace(id="render-task-1")
        exp_resp = client.post(
            f"/api/projects/{pid}/exports",
            headers=headers,
            json={"clip_id": clip_id, "aspect_ratio": "9:16", "format": "mp4"},
        )
    assert exp_resp.status_code == 202
    export_id = exp_resp.json()["export"]["id"]
    job_id = exp_resp.json()["job"]["id"]
    mock_render.assert_called_once()

    # Check job status endpoint
    job_resp = client.get(f"/api/jobs/{job_id}", headers=headers)
    assert job_resp.status_code == 200
    assert job_resp.json()["job_type"] == "video_rendering"

    # Download blocked before completion
    dl_resp = client.get(f"/api/exports/{export_id}/download", headers=headers)
    assert dl_resp.status_code == 400
