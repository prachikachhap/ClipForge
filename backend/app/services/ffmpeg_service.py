import json
import subprocess
from pathlib import Path
from typing import Any


def _run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"Command failed ({' '.join(cmd[:3])}): {result.stderr.strip()[-500:]}")
    return result


def probe_media(file_path: str | Path) -> dict[str, Any]:
    path = str(file_path)
    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        path,
    ]
    res = _run_cmd(cmd)
    data = json.loads(res.stdout or "{}")

    fmt = data.get("format", {})
    streams = data.get("streams", [])

    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration = float(fmt.get("duration") or (video_stream.get("duration") if video_stream else 0.0) or 0.0)
    width = int(video_stream["width"]) if video_stream and video_stream.get("width") else None
    height = int(video_stream["height"]) if video_stream and video_stream.get("height") else None
    codec = video_stream.get("codec_name") if video_stream else None
    audio_codec = audio_stream.get("codec_name") if audio_stream else None

    frame_rate = None
    if video_stream:
        fps_str = video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate")
        if fps_str and "/" in fps_str:
            num, den = fps_str.split("/", 1)
            if float(den) > 0:
                frame_rate = round(float(num) / float(den), 3)

    return {
        "duration": round(duration, 3),
        "width": width,
        "height": height,
        "frame_rate": frame_rate,
        "codec": codec,
        "audio_codec": audio_codec,
        "has_audio": audio_stream is not None,
    }


def generate_thumbnail(video_path: str | Path, output_path: str | Path, timestamp: float = 1.0) -> str:
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{max(0.0, timestamp):.2f}",
        "-i",
        str(video_path),
        "-vframes",
        "1",
        "-vf",
        "scale=640:-2",
        "-q:v",
        "3",
        str(output_path),
    ]
    try:
        _run_cmd(cmd)
    except RuntimeError:
        # Fallback to first frame if seek timestamp is beyond video length
        cmd[3] = "0.00"
        _run_cmd(cmd)
    return str(output_path)


def generate_filmstrip(
    video_path: str | Path,
    output_path: str | Path,
    duration: float,
    frames: int = 10,
) -> str:
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    safe_dur = max(1.0, duration)
    fps = frames / safe_dur
    vf = (
        f"fps={fps:.6f},"
        "scale=160:90:force_original_aspect_ratio=increase,"
        "crop=160:90,"
        f"tile={frames}x1"
    )
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vf",
        vf,
        "-frames:v",
        "1",
        "-q:v",
        "4",
        str(output_path),
    ]
    _run_cmd(cmd)
    return str(output_path)


def extract_audio(video_path: str | Path, output_path: str | Path) -> str:
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        str(output_path),
    ]
    _run_cmd(cmd)
    return str(output_path)


def _format_srt_time(seconds: float) -> str:
    ms = int(round(max(0.0, seconds) * 1000))
    hours = ms // 3_600_000
    ms %= 3_600_000
    minutes = ms // 60_000
    ms %= 60_000
    secs = ms // 1000
    ms %= 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def build_srt_subtitles(
    segments: list[dict[str, Any]],
    clip_start: float,
    clip_end: float,
    output_srt_path: str | Path,
    emphasis: str = "bold",
) -> Path | None:
    lines: list[str] = []
    idx = 1
    clip_duration = max(0.0, clip_end - clip_start)

    for seg in segments:
        s_start = float(seg.get("start", 0.0))
        s_end = float(seg.get("end", 0.0))
        text = str(seg.get("text", "")).strip()
        if not text:
            continue
        if s_end <= clip_start or s_start >= clip_end:
            continue

        rel_start = max(0.0, s_start - clip_start)
        rel_end = min(clip_duration, s_end - clip_start)
        if rel_end <= rel_start:
            continue

        if emphasis == "uppercase":
            text = text.upper()

        lines.append(f"{idx}\n{_format_srt_time(rel_start)} --> {_format_srt_time(rel_end)}\n{text}\n")
        idx += 1

    if not lines:
        return None

    srt_path = Path(output_srt_path)
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    srt_path.write_text("\n".join(lines), encoding="utf-8")
    return srt_path


def _hex_to_ass_color(hex_color: str, alpha: float = 1.0) -> str:
    clean = hex_color.lstrip("#")
    if len(clean) != 6:
        clean = "FFFFFF"
    r, g, b = clean[0:2], clean[2:4], clean[4:6]
    ass_alpha = int(round((1.0 - max(0.0, min(1.0, alpha))) * 255))
    return f"&H{ass_alpha:02X}{b}{g}{r}"


def _aspect_filter(
    aspect_ratio: str,
    crop_config: dict[str, Any] | None,
) -> tuple[str, str]:
    crop_cfg = crop_config or {}
    x_offset = float(crop_cfg.get("x_offset", 0.0) or 0.0)
    y_offset = float(crop_cfg.get("y_offset", 0.0) or 0.0)
    x_offset = max(-1.0, min(1.0, x_offset))
    y_offset = max(-1.0, min(1.0, y_offset))

    targets = {
        "9:16": (1080, 1920, 9 / 16),
        "16:9": (1920, 1080, 16 / 9),
        "1:1": (1080, 1080, 1.0),
    }
    if aspect_ratio not in targets:
        return "scale=trunc(iw/2)*2:trunc(ih/2)*2", "source"

    out_w, out_h, ratio = targets[aspect_ratio]
    # Crop expression that preserves aspect ratio and supports horizontal/vertical offset
    x_factor = (x_offset + 1.0) / 2.0
    y_factor = (y_offset + 1.0) / 2.0
    crop_w = f"if(gt(iw/ih,{ratio:.6f}),trunc(ih*{ratio:.6f}/2)*2,iw)"
    crop_h = f"if(gt(iw/ih,{ratio:.6f}),ih,trunc(iw/{ratio:.6f}/2)*2)"
    crop_x = f"(iw-({crop_w}))*{x_factor:.3f}"
    crop_y = f"(ih-({crop_h}))*{y_factor:.3f}"

    vf = f"crop={crop_w}:{crop_h}:{crop_x}:{crop_y},scale={out_w}:{out_h},setsar=1"
    return vf, f"{out_w}x{out_h}"


def render_clip_segment(
    source_path: str | Path,
    output_path: str | Path,
    source_start: float,
    source_end: float,
    aspect_ratio: str = "9:16",
    crop_config: dict[str, Any] | None = None,
    caption_enabled: bool = False,
    caption_style: dict[str, Any] | None = None,
    transcript_segments: list[dict[str, Any]] | None = None,
    has_audio: bool = True,
    configuration_json: dict[str, Any] | None = None,
) -> tuple[str, str]:
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.1, source_end - source_start)

    vf_parts: list[str] = []
    aspect_vf, resolution = _aspect_filter(aspect_ratio, crop_config)
    vf_parts.append(aspect_vf)

    rgb_curve = (configuration_json or {}).get("rgb_curve")
    if isinstance(rgb_curve, dict):
        rs = max(-1.0, min(1.0, float(rgb_curve.get("r", 1.0)) - 1.0))
        gs = max(-1.0, min(1.0, float(rgb_curve.get("g", 1.0)) - 1.0))
        bs = max(-1.0, min(1.0, float(rgb_curve.get("b", 1.0)) - 1.0))
        if rs != 0.0 or gs != 0.0 or bs != 0.0:
            vf_parts.append(f"colorbalance=rs={rs:.2f}:gs={gs:.2f}:bs={bs:.2f}")

    srt_path: Path | None = None
    if caption_enabled and transcript_segments:
        style = caption_style or {}
        srt_candidate = out.with_suffix(".srt")
        srt_path = build_srt_subtitles(
            segments=transcript_segments,
            clip_start=source_start,
            clip_end=source_end,
            output_srt_path=srt_candidate,
            emphasis=str(style.get("emphasis", "bold")),
        )
        if srt_path and srt_path.exists():
            font_size = int(style.get("font_size", 42))
            # Scale ASS font size sensibly for 1080p vertical/horizontal canvas
            ass_font_size = max(12, min(40, int(font_size * 0.45)))
            primary = _hex_to_ass_color(str(style.get("text_color", "#FFFFFF")), 1.0)
            outline_col = _hex_to_ass_color(str(style.get("outline_color", "#000000")), 1.0)
            bg_col = _hex_to_ass_color(
                str(style.get("bg_color", "#000000")),
                float(style.get("bg_opacity", 0.65)),
            )
            outline_w = int(style.get("outline_width", 2))
            pos = str(style.get("position", "bottom"))
            alignment = 2 if pos == "bottom" else (5 if pos == "center" else 8)
            bold_flag = -1 if style.get("emphasis", "bold") in ("bold", "uppercase") else 0

            escaped_srt = str(srt_path).replace("\\", "/").replace(":", "\\:")
            force_style = (
                f"FontName=Arial,FontSize={ass_font_size},Bold={bold_flag},"
                f"PrimaryColour={primary},OutlineColour={outline_col},BackColour={bg_col},"
                f"BorderStyle=3,Outline={outline_w},Shadow=0,Alignment={alignment},MarginV=35"
            )
            vf_parts.append(f"subtitles='{escaped_srt}':force_style='{force_style}'")

    vf_chain = ",".join(vf_parts)

    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{source_start:.3f}",
        "-i",
        str(source_path),
        "-t",
        f"{duration:.3f}",
        "-vf",
        vf_chain,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
    ]

    if has_audio:
        cmd.extend(["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"])
    else:
        cmd.append("-an")

    cmd.extend(["-movflags", "+faststart", str(out)])

    try:
        _run_cmd(cmd)
    finally:
        if srt_path and srt_path.exists():
            srt_path.unlink(missing_ok=True)

    return str(out), resolution


def concatenate_clips(clip_paths: list[str | Path], output_path: str | Path) -> str:
    if len(clip_paths) == 1:
        src = Path(clip_paths[0])
        dst = Path(output_path)
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.resolve() != dst.resolve():
            src.replace(dst)
        return str(dst)

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    concat_list = out.with_suffix(".txt")
    lines = [f"file '{Path(p).resolve().as_posix()}'" for p in clip_paths]
    concat_list.write_text("\n".join(lines), encoding="utf-8")

    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_list),
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        str(out),
    ]
    try:
        _run_cmd(cmd)
    finally:
        concat_list.unlink(missing_ok=True)
    return str(out)
