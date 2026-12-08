from pathlib import Path
from typing import Any

from app.core.config import get_settings

_whisper_model = None


def _get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel

        settings = get_settings()
        _whisper_model = WhisperModel(
            settings.WHISPER_MODEL_SIZE,
            device=settings.WHISPER_DEVICE,
            compute_type=settings.WHISPER_COMPUTE_TYPE,
        )
    return _whisper_model


def transcribe_audio(audio_path: str | Path) -> tuple[str, list[dict[str, Any]]]:
    model = _get_whisper_model()
    segments_iter, info = model.transcribe(
        str(audio_path),
        beam_size=5,
        vad_filter=True,
    )

    segments: list[dict[str, Any]] = []
    for idx, seg in enumerate(segments_iter, start=1):
        text = seg.text.strip()
        if not text:
            continue
        segments.append(
            {
                "id": idx,
                "start": round(float(seg.start), 2),
                "end": round(float(seg.end), 2),
                "text": text,
            }
        )

    language = getattr(info, "language", "en") or "en"
    return language, segments
