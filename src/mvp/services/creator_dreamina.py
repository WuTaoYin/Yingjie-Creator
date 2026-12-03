"""Dreamina（即梦）官方 CLI 适配层。

把即梦工作流（text2image / image2video / query_result）封装成可测试的纯函数：
参数契约以 `dreamina <subcommand> -h` 为准（2026-11-21 实测 v1.4.10），
不硬编码模型能力；模型不在支持列表时省略模型参数走 CLI 默认路径。
所有错误均为中文；超时类错误标记 uncertain，调用方不得自动重复提交付费任务。
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Callable

IMAGE_RATIOS = {"21:9", "16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"}
IMAGE_MODEL_VERSIONS = {"3.0", "3.1", "4.0", "4.1", "4.5", "4.6", "4.7", "5.0"}
VIDEO_MODEL_VERSIONS = {
    "seedance1.0fast", "seedance1.0", "seedance1.5pro", "seedance2.0",
    "seedance2.0fast", "seedance2.0_vip", "seedance2.0fast_vip", "seedance2.0mini",
}
_VIDEO_DURATION_RANGES = {"seedance1.0fast": (3, 10), "seedance1.0": (3, 10), "seedance1.5pro": (4, 12)}
_MEDIA_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov"}


class DreaminaError(Exception):
    """即梦 CLI 调用失败；uncertain=True 表示受理结果待确认，禁止自动重提。"""

    def __init__(self, message: str, *, uncertain: bool = False):
        super().__init__(message)
        self.uncertain = uncertain


def find_dreamina() -> str | None:
    found = shutil.which("dreamina")
    if found:
        return found
    candidate = Path.home() / "bin" / ("dreamina.exe" if os.name == "nt" else "dreamina")
    return str(candidate) if candidate.is_file() else None


def run_cli(args: list[str], *, timeout: int = 120, binary: str | None = None) -> str:
    exe = binary or find_dreamina()
    if not exe:
        raise DreaminaError("未找到 dreamina CLI；请先安装并执行 dreamina 登录。")
    try:
        completed = subprocess.run(
            [exe, *args], capture_output=True, text=True, timeout=timeout,
            encoding="utf-8", errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        raise DreaminaError("Dreamina CLI 响应超时；受理结果待确认，请勿重复提交。", uncertain=True) from None
    except OSError as exc:
        raise DreaminaError(f"无法启动 Dreamina CLI：{exc}") from None
    if completed.returncode != 0:
        detail = ((completed.stdout or "") + (completed.stderr or "")).strip()[:400]
        raise DreaminaError(f"Dreamina CLI 执行失败（exit {completed.returncode}）：{detail or '无输出'}")
    return completed.stdout or ""


def parse_task_output(text: str) -> dict[str, Any]:
    stripped = (text or "").strip()
    try:
        body = json.loads(stripped)
        if isinstance(body, dict):
            return body
    except ValueError:
        pass
    for match in reversed(list(re.finditer(r"\{[^{}]*\}", stripped))):
        try:
            body = json.loads(match.group(0))
        except ValueError:
            continue
        if isinstance(body, dict) and ("submit_id" in body or "gen_status" in body):
            return body
    fields: dict[str, Any] = {}
    for key in ("submit_id", "gen_status", "fail_reason"):
        found = re.search(rf'"?{key}"?\s*:\s*"([^"]*)"', stripped)
        if found:
            fields[key] = found.group(1)
    return fields


def text2image_args(prompt: str, ratio: str, *, model_version: str | None = None, generate_num: int = 1) -> list[str]:
    if not prompt or not prompt.strip():
        raise DreaminaError("生图提示词不能为空。")
    if ratio not in IMAGE_RATIOS:
        raise DreaminaError(f"即梦不支持的画幅比例：{ratio}。")
    if not 1 <= generate_num <= 10:
        raise DreaminaError("即梦单次生图数量需为 1-10。")
    args = ["text2image", f"--prompt={prompt}", f"--ratio={ratio}", f"--generate_num={generate_num}", "--poll=0"]
    if model_version in IMAGE_MODEL_VERSIONS:
        args.append(f"--model_version={model_version}")
    return args


def image2video_args(image_path: str | Path, prompt: str, *, duration: int | None = None, model_version: str | None = None) -> list[str]:
    if not Path(image_path).is_file():
        raise DreaminaError("首帧图片不存在，无法提交即梦图生视频。")
    if not prompt or not prompt.strip():
        raise DreaminaError("视频提示词不能为空。")
    args = ["image2video", f"--image={Path(image_path)}", f"--prompt={prompt}", "--poll=0"]
    if model_version in VIDEO_MODEL_VERSIONS:
        low, high = _VIDEO_DURATION_RANGES.get(model_version, (4, 15))
        seconds = max(low, min(high, int(duration or 5)))
        args += [f"--model_version={model_version}", f"--duration={seconds}", "--video_resolution=720p"]
    return args


def query_args(submit_id: str, download_dir: str | Path | None = None) -> list[str]:
    if not isinstance(submit_id, str) or not submit_id.strip():
        raise DreaminaError("缺少即梦任务 submit_id。")
    args = ["query_result", f"--submit_id={submit_id}"]
    if download_dir is not None:
        args.append(f"--download_dir={download_dir}")
    return args


def submit_and_collect(
    args: list[str],
    *,
    download_dir: str | Path,
    deadline_seconds: float,
    interval: float = 5,
    runner: Callable[..., str] = run_cli,
    sleeper: Callable[[float], None] = time.sleep,
) -> tuple[str, list[Path]]:
    """提交异步任务并轮询到终态；成功后下载媒体。返回 (submit_id, 媒体文件列表)。"""
    submit = parse_task_output(runner(args, timeout=180))
    status = str(submit.get("gen_status") or "").lower()
    if status == "fail":
        raise DreaminaError(f"即梦任务失败：{submit.get('fail_reason') or '未知原因'}")
    submit_id = submit.get("submit_id")
    if not isinstance(submit_id, str) or not submit_id:
        raise DreaminaError("即梦未返回 submit_id；受理结果待确认，请勿重复提交。", uncertain=True)
    deadline = time.monotonic() + deadline_seconds
    last = submit
    while status not in {"success", "fail"}:
        if time.monotonic() >= deadline:
            raise DreaminaError("即梦任务查询超时；受理结果待确认，请勿重复提交。", uncertain=True)
        sleeper(interval)
        last = parse_task_output(runner(query_args(submit_id), timeout=120))
        status = str(last.get("gen_status") or "").lower()
    if status == "fail":
        raise DreaminaError(f"即梦任务失败：{last.get('fail_reason') or '未知原因'}")
    runner(query_args(submit_id, download_dir), timeout=300)
    files = sorted(
        path for path in Path(download_dir).iterdir()
        if path.is_file() and path.suffix.lower() in _MEDIA_SUFFIXES
    )
    if not files:
        raise DreaminaError("即梦任务成功但未下载到媒体文件。")
    return submit_id, files
