"""2026-11-21 即梦 Dreamina CLI 适配层与通道 dispatch 回归（全程 mock，不提交真实付费任务）。"""
from __future__ import annotations

import base64
import json

import pytest
from fastapi.testclient import TestClient

from mvp.app import app
from mvp.services import creator_api
from mvp.services import creator_dreamina as dreamina

PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(creator_api, "SETTINGS_PATH", tmp_path / "creator_srai.json")
    monkeypatch.setattr(creator_api, "_read_settings", lambda: {"image_provider": "dreamina", "video_provider": "dreamina"})
    return TestClient(app)


def test_parse_task_output_json_and_fallback():
    assert dreamina.parse_task_output('{"submit_id":"abc","gen_status":"querying"}')["submit_id"] == "abc"
    mixed = '日志一行\n{"submit_id":"abc","gen_status":"success"}\n尾部'
    assert dreamina.parse_task_output(mixed)["gen_status"] == "success"
    loose = 'submit_id: "x1" gen_status: "fail" fail_reason: "额度不足"'
    parsed = dreamina.parse_task_output(loose)
    assert parsed["submit_id"] == "x1" and parsed["fail_reason"] == "额度不足"


def test_text2image_args_contract():
    args = dreamina.text2image_args("一只陶狗", "16:9", model_version="4.5", generate_num=2)
    assert "--ratio=16:9" in args and "--model_version=4.5" in args and "--generate_num=2" in args
    assert not any(a.startswith("--model_version") for a in dreamina.text2image_args("p", "1:1", model_version="9.9"))
    with pytest.raises(dreamina.DreaminaError):
        dreamina.text2image_args("p", "5:4")
    with pytest.raises(dreamina.DreaminaError):
        dreamina.text2image_args("p", "1:1", generate_num=0)


def test_image2video_args_contract(tmp_path):
    frame = tmp_path / "frame.png"
    frame.write_bytes(PNG_1PX)
    args = dreamina.image2video_args(frame, "推镜头", duration=20, model_version="seedance1.0")
    assert "--duration=10" in args and "--video_resolution=720p" in args
    basic = dreamina.image2video_args(frame, "推镜头", duration=20, model_version="sora")
    assert not any(a.startswith(("--duration", "--model_version")) for a in basic)
    with pytest.raises(dreamina.DreaminaError):
        dreamina.image2video_args(tmp_path / "missing.png", "p")


def test_submit_and_collect_polls_and_downloads(tmp_path):
    calls: list[list[str]] = []

    def fake_runner(args, **kwargs):
        calls.append(args)
        if args[0] in {"text2image", "image2video"}:
            return '{"submit_id":"s1","gen_status":"querying"}'
        if any(a.startswith("--download_dir") for a in args):
            (tmp_path / "result.png").write_bytes(PNG_1PX)
        return '{"submit_id":"s1","gen_status":"success"}'

    submit_id, files = dreamina.submit_and_collect(
        ["text2image", "--prompt=p", "--ratio=1:1"], download_dir=tmp_path,
        deadline_seconds=30, sleeper=lambda _s: None, runner=fake_runner)
    assert submit_id == "s1" and [p.name for p in files] == ["result.png"]
    assert calls[0][0] == "text2image" and any(a[0] == "query_result" for a in calls[1:])


def test_submit_and_collect_fail_and_uncertain(tmp_path):
    with pytest.raises(dreamina.DreaminaError) as fail:
        dreamina.submit_and_collect(["text2image"], download_dir=tmp_path, deadline_seconds=5,
            sleeper=lambda _s: None, runner=lambda *a, **k: '{"gen_status":"fail","fail_reason":"额度不足"}')
    assert not fail.value.uncertain and "额度不足" in str(fail.value)
    with pytest.raises(dreamina.DreaminaError) as uncertain:
        dreamina.submit_and_collect(["text2image"], download_dir=tmp_path, deadline_seconds=5,
            sleeper=lambda _s: None, runner=lambda *a, **k: "{}")
    assert uncertain.value.uncertain


def test_images_dreamina_dispatch(client, monkeypatch, tmp_path):
    source = tmp_path / "out.png"
    source.write_bytes(PNG_1PX)
    monkeypatch.setattr(dreamina, "submit_and_collect", lambda *a, **k: ("s1", [source]))
    response = client.post("/api/creator/images", data={"prompt": "绿釉陶狗", "aspectRatio": "16:9", "count": "1"})
    assert response.status_code == 202
    task_id = response.json()["taskId"]
    assert task_id.startswith("imglocal:")
    status_body = client.get(f"/api/creator/tasks/{task_id}").json()
    assert status_body["status"] == "succeeded"
    media_url = status_body["result"]["media"][0]["url"]
    assert client.get(media_url).content == PNG_1PX


@pytest.mark.parametrize("file_field", ["shotImages", "referenceImages[0]"])
def test_video_dreamina_dispatch(client, monkeypatch, tmp_path, file_field):
    source = tmp_path / "out.mp4"
    source.write_bytes(b"fakevideo")
    monkeypatch.setattr(dreamina, "submit_and_collect", lambda *a, **k: ("s2", [source]))
    response = client.post(
        "/api/creator/image-to-video",
        data={"shots": json.dumps([{"durationSeconds": 5, "visual": "展厅前推", "cameraMovement": "匀速前推"}])},
        files={file_field: ("frame.png", PNG_1PX, "image/png")},
    )
    assert response.status_code == 202
    task_id = response.json()["taskId"]
    assert task_id.startswith("viddm:")
    status_body = client.get(f"/api/creator/tasks/{task_id}").json()
    assert status_body["status"] == "succeeded"
    assert status_body["result"]["media"][0]["mediaType"] == "video"
    assert client.get(f"/api/creator/tasks/{task_id}/content").content == b"fakevideo"


def test_video_dreamina_rejects_multiple_explicit_references_before_generation(client, monkeypatch):
    def unexpected_generation(*_args, **_kwargs):
        pytest.fail("the single-frame Dreamina route must not silently drop references")

    monkeypatch.setattr(dreamina, "submit_and_collect", unexpected_generation)
    response = client.post(
        "/api/creator/image-to-video",
        data={"shots": '[{"durationSeconds":8,"visual":"小院迎接主人"}]'},
        files=[
            ("referenceImages[0]", ("person.png", PNG_1PX, "image/png")),
            ("referenceImages[1]", ("dog.png", PNG_1PX, "image/png")),
        ],
    )
    assert response.status_code == 400
    assert response.headers.get("X-Creator-Submission-State") == "rejected"
    assert "多图参考请切换至中转站通道" in response.json()["detail"]


def test_settings_provider_validation(client):
    assert client.put("/api/creator/settings", json={"imageProvider": "nope"}).status_code == 400
    body = client.put("/api/creator/settings", json={"imageProvider": "dreamina", "videoProvider": "gateway"}).json()
    assert body["imageProvider"] == "dreamina" and body["videoProvider"] == "gateway"
    assert "dreaminaAvailable" in body


def test_gateway_default_still_requires_key(client, monkeypatch):
    monkeypatch.setattr(creator_api, "_read_settings", lambda: {})
    response = client.post("/api/creator/images", data={"prompt": "p", "aspectRatio": "16:9", "count": "1"})
    assert response.status_code == 503
