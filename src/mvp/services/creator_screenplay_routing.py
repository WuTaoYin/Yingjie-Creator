"""Normalize provider screenplay responses and map them to storyboard shots."""
from typing import Any

MAX_SCENES = 40
MAX_SCENE_SECONDS = 15


def _clamp_seconds(value: Any, default: int = 5) -> int:
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        return default
    return max(1, min(MAX_SCENE_SECONDS, seconds))


def normalize_generated_screenplay(parsed: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """把文本模型返回规范成 ScreenplayDraft 形状；总时长以 scenes 求和为准。"""
    raw_scenes = parsed.get("scenes")
    if not isinstance(raw_scenes, list) or not raw_scenes:
        raise ValueError("文本模型返回的剧本没有 scenes，请重试。")
    scenes = []
    for index, raw in enumerate(raw_scenes[:MAX_SCENES], 1):
        if not isinstance(raw, dict):
            continue
        action = str(raw.get("action") or raw.get("visual") or "").strip()
        title = str(raw.get("title") or "").strip() or f"镜{index}"
        if not action:
            action = title
        scenes.append({
            "id": f"scene-{index:02d}",
            "title": title,
            "location": str(raw.get("location") or ""),
            "durationSeconds": _clamp_seconds(raw.get("durationSeconds")),
            "action": action,
            "dialogue": str(raw.get("dialogue") or ""),
            "narration": str(raw.get("narration") or ""),
            "cameraMovement": str(raw.get("cameraMovement") or ""),
            "shotSize": str(raw.get("shotSize") or ""),
        })
    if not scenes:
        raise ValueError("文本模型返回的剧本没有可用场景，请重试。")
    return {
        "title": str(parsed.get("title") or payload.get("title") or "未命名短片").strip() or "未命名短片",
        "logline": str(parsed.get("logline") or "").strip(),
        "scenes": scenes,
        "totalDurationSeconds": sum(scene["durationSeconds"] for scene in scenes),
        "provenance": "gateway",
    }


def storyboard_from_screenplay(screenplay: dict[str, Any], aspect_ratio: str, reference_ids: list[str]) -> dict[str, Any]:
    """生成剧本→分镜 1:1 确定性映射：每个 scene 一镜，画面=action，运镜/景别缺省补默认。"""
    shots = []
    for index, scene in enumerate(screenplay.get("scenes") or [], 1):
        if not isinstance(scene, dict):
            continue
        visual = str(scene.get("action") or scene.get("visual") or "").strip() or str(scene.get("title") or f"镜{index}")
        shots.append({
            "id": f"shot-{index:02d}",
            "title": str(scene.get("title") or f"镜{index}"),
            "durationSeconds": _clamp_seconds(scene.get("durationSeconds")),
            "shotSize": str(scene.get("shotSize") or "") or "medium",
            "visual": visual,
            "cameraMovement": str(scene.get("cameraMovement") or "") or "固定机位，缓慢推近",
            "dialogue": str(scene.get("dialogue") or ""),
            "narration": str(scene.get("narration") or ""),
            "referenceAssetIds": list(reference_ids),
        })
    return {
        "title": str(screenplay.get("title") or "生成剧本"),
        "aspectRatio": aspect_ratio,
        "shots": shots,
        "totalDurationSeconds": sum(shot["durationSeconds"] for shot in shots),
        "provenance": "gateway",
    }