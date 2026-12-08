from pathlib import Path
from unittest.mock import patch

import pytest

from app.services.ffmpeg_service import _aspect_filter, build_srt_subtitles
from app.services.ollama_service import suggest_interesting_clips


def test_build_srt_subtitles_clamps_and_offsets(tmp_path: Path):
    segments = [
        {"id": 1, "start": 8.0, "end": 12.0, "text": "Before and overlapping"},
        {"id": 2, "start": 12.5, "end": 15.0, "text": "Middle segment"},
        {"id": 3, "start": 25.0, "end": 30.0, "text": "Outside clip"},
    ]
    srt_file = build_srt_subtitles(
        segments=segments,
        clip_start=10.0,
        clip_end=20.0,
        output_srt_path=tmp_path / "test.srt",
        emphasis="uppercase",
    )
    assert srt_file is not None
    content = srt_file.read_text(encoding="utf-8")
    assert "00:00:00,000 --> 00:00:02,000" in content
    assert "BEFORE AND OVERLAPPING" in content
    assert "MIDDLE SEGMENT" in content
    assert "Outside clip" not in content


def test_aspect_filter_ratios():
    vf_916, res_916 = _aspect_filter("9:16", {"x_offset": 0.0, "y_offset": 0.0})
    assert "scale=1080:1920" in vf_916
    assert res_916 == "1080x1920"

    vf_11, res_11 = _aspect_filter("1:1", None)
    assert "scale=1080:1080" in vf_11
    assert res_11 == "1080x1080"

    vf_orig, res_orig = _aspect_filter("original", None)
    assert res_orig == "source"
    assert "crop=" not in vf_orig


def test_ollama_suggestions_validation():
    mock_output = {
        "clips": [
            {
                "title": "Great Insight",
                "start_time": 10.0,
                "end_time": 40.0,
                "reason": "Strong explanation",
                "description": "Explains the core idea",
                "hook": "Here is why this matters",
            },
            {
                "title": "Out of bounds",
                "start_time": 500.0,
                "end_time": 530.0,
            },
        ]
    }
    segments = [{"id": 1, "start": 10.0, "end": 40.0, "text": "Here is why this matters"}]
    with patch("app.services.ollama_service._call_ollama_chat", return_value=mock_output):
        results = suggest_interesting_clips(segments=segments, scenes=[], video_duration=100.0)

    assert len(results) == 1
    assert results[0]["title"] == "Great Insight"
    assert results[0]["start_time"] == 10.0
    assert results[0]["end_time"] == 40.0


def test_ollama_unavailable_raises_clear_error():
    segments = [{"id": 1, "start": 0.0, "end": 5.0, "text": "Hello"}]
    with patch(
        "app.services.ollama_service._call_ollama_chat",
        side_effect=RuntimeError("Ollama is unavailable"),
    ):
        with pytest.raises(RuntimeError, match="Ollama is unavailable"):
            suggest_interesting_clips(segments=segments, scenes=[], video_duration=60.0)
