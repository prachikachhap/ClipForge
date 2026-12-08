import json
import re
from typing import Any

import httpx

from app.core.config import get_settings


def _extract_json_block(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise ValueError("Ollama returned invalid JSON output")


def _call_ollama_chat(system_prompt: str, user_prompt: str, timeout: float = 90.0) -> dict[str, Any]:
    settings = get_settings()
    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat"
    payload = {
        "model": settings.OLLAMA_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "stream": False,
        "format": "json",
        "options": {"temperature": 0.2},
    }

    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(url, json=payload)
    except httpx.RequestError as exc:
        raise RuntimeError(
            f"Ollama is unavailable at {settings.OLLAMA_BASE_URL}. "
            "Ensure Ollama is running and the model is pulled, or create clips manually."
        ) from exc

    if resp.status_code == 404:
        raise RuntimeError(
            f"Ollama model '{settings.OLLAMA_MODEL}' was not found. "
            f"Run 'ollama pull {settings.OLLAMA_MODEL}' or check Settings."
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"Ollama returned error {resp.status_code}: {resp.text[:300]}")

    data = resp.json()
    content = data.get("message", {}).get("content", "")
    if not content:
        raise RuntimeError("Ollama returned an empty response")
    return _extract_json_block(content)


def suggest_interesting_clips(
    segments: list[dict[str, Any]],
    scenes: list[dict[str, Any]],
    video_duration: float,
    max_suggestions: int = 6,
) -> list[dict[str, Any]]:
    if not segments:
        raise ValueError("Transcript has no segments to analyze")

    transcript_lines = [
        f"[{seg['start']:.2f}s - {seg['end']:.2f}s] {seg['text']}"
        for seg in segments[:250]
    ]
    scene_lines = [
        f"Scene {idx + 1}: {s['start_time']:.2f}s - {s['end_time']:.2f}s"
        for idx, s in enumerate(scenes[:80])
    ]

    system_prompt = (
        "You are an expert short-form video editor. Analyze the timestamped transcript and "
        "optional scene boundaries to identify 3 to 6 engaging, self-contained moments suitable "
        "for YouTube Shorts, Instagram Reels, or TikTok (ideally 15-60 seconds, or shorter if the video is short). "
        "Return ONLY valid JSON with a top-level 'clips' array. Each item must have: "
        "'title' (string), 'start_time' (number in seconds), 'end_time' (number in seconds), "
        "'reason' (string), 'description' (string), 'hook' (string)."
    )

    user_prompt = (
        f"Video duration: {video_duration:.2f} seconds.\n\n"
        f"Transcript:\n{chr(10).join(transcript_lines)}\n\n"
        + (f"Visual scenes:\n{chr(10).join(scene_lines)}\n\n" if scene_lines else "")
        + f"Return up to {max_suggestions} clip suggestions as JSON."
    )

    parsed = _call_ollama_chat(system_prompt, user_prompt, timeout=120.0)
    raw_clips = parsed.get("clips")
    if not isinstance(raw_clips, list):
        raise ValueError("AI output did not contain a 'clips' list")

    validated: list[dict[str, Any]] = []
    for item in raw_clips[:max_suggestions]:
        if not isinstance(item, dict):
            continue
        try:
            start = float(item.get("start_time", 0.0))
            end = float(item.get("end_time", 0.0))
        except (TypeError, ValueError):
            continue

        if start < 0.0 or start >= video_duration or end > video_duration + 0.5 or end - start < 1.0:
            continue
        end = min(video_duration, end)

        title = str(item.get("title") or "Suggested Clip").strip()[:255]
        validated.append(
            {
                "title": title,
                "start_time": round(start, 2),
                "end_time": round(end, 2),
                "reason": str(item.get("reason") or "Engaging segment").strip(),
                "description": str(item.get("description") or "").strip(),
                "hook": str(item.get("hook") or "").strip(),
            }
        )

    if not validated:
        raise ValueError("AI did not produce any valid clip timestamps within video duration")
    return validated


def interpret_edit_instruction(
    instruction: str,
    source_start: float,
    source_end: float,
    media_duration: float,
    aspect_ratio: str,
    caption_enabled: bool,
    transcript_segments: list[dict[str, Any]],
) -> dict[str, Any]:
    nearby_segments = [
        f"[{s['start']:.2f}s - {s['end']:.2f}s] {s['text']}"
        for s in transcript_segments
        if float(s.get("end", 0)) >= max(0.0, source_start - 15.0)
        and float(s.get("start", 0)) <= min(media_duration, source_end + 15.0)
    ][:40]

    system_prompt = (
        "You are an AI video editing assistant. Convert the user's natural-language editing instruction "
        "into structured JSON timeline parameters. NEVER output shell commands or FFmpeg arguments. "
        "Allowed JSON keys: 'source_start' (number), 'source_end' (number), "
        "'aspect_ratio' (one of 'original', '9:16', '16:9', '1:1'), "
        "'caption_enabled' (boolean), 'title' (string), 'summary' (short explanation of what changed). "
        "Only include keys that should change plus 'summary'."
    )

    user_prompt = (
        f"Current clip state:\n"
        f"- source_start: {source_start:.2f}s\n"
        f"- source_end: {source_end:.2f}s\n"
        f"- current_duration: {source_end - source_start:.2f}s\n"
        f"- media_total_duration: {media_duration:.2f}s\n"
        f"- aspect_ratio: {aspect_ratio}\n"
        f"- caption_enabled: {caption_enabled}\n\n"
        + (f"Nearby transcript:\n{chr(10).join(nearby_segments)}\n\n" if nearby_segments else "")
        + f"User instruction: {instruction}\n"
        "Return JSON only."
    )

    parsed = _call_ollama_chat(system_prompt, user_prompt, timeout=60.0)
    if not isinstance(parsed, dict):
        raise ValueError("AI returned invalid edit instruction format")
    return parsed
