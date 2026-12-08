from pathlib import Path
from typing import Any


def detect_video_scenes(video_path: str | Path, threshold: float = 27.0) -> list[dict[str, Any]]:
    from scenedetect import ContentDetector, SceneManager, open_video

    video = open_video(str(video_path))
    scene_manager = SceneManager()
    scene_manager.add_detector(ContentDetector(threshold=threshold))
    scene_manager.detect_scenes(video)
    scene_list = scene_manager.get_scene_list()

    results: list[dict[str, Any]] = []
    for idx, (start_tc, end_tc) in enumerate(scene_list, start=1):
        start_sec = round(float(start_tc.get_seconds()), 3)
        end_sec = round(float(end_tc.get_seconds()), 3)
        if end_sec <= start_sec:
            continue
        results.append(
            {
                "start_time": start_sec,
                "end_time": end_sec,
                "metadata": {
                    "scene_index": idx,
                    "frame_start": start_tc.get_frames(),
                    "frame_end": end_tc.get_frames(),
                },
            }
        )
    return results
