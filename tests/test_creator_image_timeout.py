"""Image submission durability regressions; no paid provider calls are made."""
from __future__ import annotations

import asyncio
import base64
import json
import os
import random
from io import BytesIO

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from starlette.background import BackgroundTasks
from starlette.datastructures import UploadFile

from mvp.app import app
from mvp.services import creator_api


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(creator_api, "SETTINGS_PATH", tmp_path / "settings.json")
    monkeypatch.setattr(creator_api, "_read_settings", lambda: {
        "image_api_key": "image-secret-test", "image_model": "gpt-image-2.6-flare",
    })
    return TestClient(app)


def image_request(client, request_id="image-request-regression", **changes):
    return client.post("/api/creator/images", data={
        "prompt": "青玉香器，保持回纹，木案静物", "count": "1", "aspectRatio": "1:1",
        "requestId": request_id, **changes,
    })


@pytest.mark.parametrize("with_reference", [False, True])
def test_synchronous_image_calls_allow_more_than_90_seconds_but_other_requests_do_not(client, monkeypatch, with_reference):
    calls = []

    async def handler(request):
        path = request.url.path
        calls.append((path, request.extensions["timeout"]))
        if path.endswith("/batches"):
            return httpx.Response(404, json={"error": {"code": "BATCH_IMAGE_DISABLED"}})
        if path.endswith(("/generations", "/edits")):
            # Simulate an upstream whose first response arrives at t=91s.
            if request.extensions["timeout"]["read"] <= 91:
                raise httpx.ReadTimeout("simulated slow image", request=request)
            return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(b"image-after-91s").decode()}]})
        return httpx.Response(200, json={"data": []})

    original = httpx.AsyncClient
    monkeypatch.setattr(creator_api.httpx, "AsyncClient", lambda *a, **kw: original(*a, transport=httpx.MockTransport(handler), **kw))
    response = client.post("/api/creator/images", data={"prompt": "青玉香器", "count": "1"},
        files={"referenceImages": ("reference.png", b"reference", "image/png")} if with_reference else None)
    snapshot = client.get(f"/api/creator/tasks/{response.json()['taskId']}").json()
    assert snapshot["status"] == "succeeded"
    assert calls[0][1]["read"] == 90.0
    assert calls[1][1]["read"] == 600.0
    assert calls[1][1]["connect"] == 15.0
    assert client.get(snapshot["result"]["media"][0]["url"]).content == b"image-after-91s"
    asyncio.run(creator_api._upstream_request("GET", "/models", "test"))
    assert calls[-1][1]["read"] == 90.0


def test_initial_receipt_is_saved_before_any_provider_call_and_repeated_request_is_not_rescheduled(client, monkeypatch):
    scheduled = []
    monkeypatch.setattr(BackgroundTasks, "add_task", lambda self, func, *a, **kw: scheduled.append((func, a, kw)))
    first = image_request(client)
    second = image_request(client)
    assert first.status_code == second.status_code == 202
    assert first.json()["taskId"] == second.json()["taskId"]
    assert first.json()["status"] == "queued"
    assert len(scheduled) == 1
    assert client.get("/api/creator/image-requests/image-request-regression").json()["taskId"] == first.json()["taskId"]
    assert image_request(client, prompt="不同创作不能复用旧请求身份").status_code == 409
    nonce = first.json()["taskId"].split(":")[1]
    assert "image-secret-test" not in creator_api._local_image_job_path(nonce).read_text(encoding="utf-8")


@pytest.mark.parametrize("failure_point", ["batch", "single"])
def test_read_timeout_retains_unknown_acceptance_without_fallback_or_paid_retry(client, monkeypatch, failure_point):
    calls = []

    async def upstream(method, path, key, **kwargs):
        calls.append(path)
        if path == "/images/batches" and failure_point == "single":
            return httpx.Response(404, json={"error": {"code": "BATCH_IMAGE_DISABLED"}})
        raise HTTPException(504, "SRAI 响应超时。", headers={"X-Creator-Submission-State": "uncertain"})

    monkeypatch.setattr(creator_api, "_upstream_request", upstream)
    response = image_request(client)
    task_id = response.json()["taskId"]
    snapshot = client.get(f"/api/creator/tasks/{task_id}").json()
    assert snapshot["status"] == "awaiting_provider"
    assert snapshot["progress"] == 0
    assert snapshot["result"] is None
    assert "不会自动" in snapshot["message"]
    expected_calls = ["/images/batches"] if failure_point == "batch" else ["/images/batches", "/images/generations"]
    assert calls == expected_calls
    assert image_request(client).json()["taskId"] == task_id
    for _ in range(2):
        assert client.get("/api/creator/image-requests/image-request-regression").json()["status"] == "awaiting_provider"
    assert calls == expected_calls


@pytest.mark.parametrize("later_output", ["succeeded", "rejected", "uncertain"])
def test_gpt_image_reference_fallback_submits_single_outputs_and_preserves_completed_images(client, monkeypatch, later_output):
    calls = []
    reference = ("relic.jpg", b"reference-image", "image/jpeg")

    async def upstream(method, path, key, **kwargs):
        assert method == "POST"
        calls.append((path, kwargs))
        if path == "/images/batches":
            assert kwargs["json_body"]["items"][0]["output_count"] == 3
            return httpx.Response(404, json={"error": {"code": "BATCH_IMAGE_DISABLED"}})
        output = len(calls) - 1
        assert path == "/images/edits"
        assert kwargs["data"]["n"] == "1"
        assert kwargs["files"] == [("image", reference)]
        if output == 2 and later_output == "rejected":
            return httpx.Response(422, json={"error": {"message": "provider validation refused"}})
        if output == 2 and later_output == "uncertain":
            raise HTTPException(504, "上游受理结果待确认。", headers={"X-Creator-Submission-State": "uncertain"})
        content = base64.b64encode(f"candidate-{output}".encode()).decode()
        return httpx.Response(200, json={"data": [{"b64_json": content}]})

    monkeypatch.setattr(creator_api, "_upstream_request", upstream)
    data = {"prompt": "钩织钥匙挂件", "count": "3", "aspectRatio": "1:1", "requestId": "multi-image-regression"}
    files = {"referenceImages": reference}
    receipt = client.post("/api/creator/images", data=data, files=files).json()
    task_id = receipt["taskId"]
    nonce = task_id.split(":")[1]
    snapshot = client.get(f"/api/creator/tasks/{task_id}").json()
    expected_status = {"succeeded": "succeeded", "rejected": "failed", "uncertain": "awaiting_provider"}
    expected_media = 3 if later_output == "succeeded" else 1
    expected_calls = 3 if later_output == "succeeded" else 2
    assert snapshot["status"] == expected_status[later_output]
    assert snapshot["progress"] == (pytest.approx(100 / 3) if later_output == "uncertain" else 100)
    if later_output != "succeeded":
        assert "已保存 1/3 张图片" in snapshot["error"]
        assert client.get(f"/api/creator/tasks/{task_id}/content?image_index=1").status_code == 404
    results = snapshot["result"]["media"]
    assert len(results) == expected_media
    for index, media in enumerate(results, start=1):
        assert client.get(media["url"]).content == f"candidate-{index}".encode()
    assert client.post("/api/creator/images", data=data, files=files).json()["taskId"] == task_id
    assert [kwargs["headers"]["Idempotency-Key"] for _, kwargs in calls[1:]] == [
        f"creator-{nonce}-single-{index}" for index in range(1, expected_calls + 1)
    ]


@pytest.mark.parametrize("with_reference", [False, True])
def test_unexpected_sync_generation_error_preserves_unknown_acceptance(client, monkeypatch, with_reference):
    calls = []

    async def upstream(method, path, key, **kwargs):
        calls.append(path)
        if path == "/images/batches":
            return httpx.Response(404, json={"error": {"code": "BATCH_IMAGE_DISABLED"}})
        raise RuntimeError("Unexpected failure after the provider may have received the request")

    monkeypatch.setattr(creator_api, "_upstream_request", upstream)
    data = {"prompt": "青玉香器", "count": "1", "requestId": "unexpected-sync-error"}
    files = {"referenceImages": ("reference.png", b"reference", "image/png")} if with_reference else None
    receipt = client.post("/api/creator/images", data=data, files=files).json()
    for _ in range(2):
        snapshot = client.get(f"/api/creator/tasks/{receipt['taskId']}").json()
        assert snapshot["status"] == "awaiting_provider"
        assert snapshot["progress"] == 0
        assert snapshot["result"] is None
    assert client.post("/api/creator/images", data=data, files=files).json()["taskId"] == receipt["taskId"]
    assert calls == ["/images/batches", "/images/edits" if with_reference else "/images/generations"]


def test_batch_task_keeps_local_identity_and_downloads_provider_result(client, monkeypatch):
    calls = []

    async def upstream(method, path, key, **kwargs):
        calls.append((method, path))
        if method == "POST":
            return httpx.Response(202, json={"id": "batch-real-identity", "status": "queued"})
        if path.endswith("/items"):
            return httpx.Response(200, json={"items": [{"custom_id": "creator_image_001", "status": "succeeded"}]})
        if path.endswith("/content"):
            return httpx.Response(200, content=b"batch-generated-image", headers={"content-type": "image/png"})
        return httpx.Response(200, json={"status": "succeeded"})

    monkeypatch.setattr(creator_api, "_upstream_request", upstream)
    receipt = image_request(client).json()
    snapshot = client.get(f"/api/creator/tasks/{receipt['taskId']}").json()
    assert snapshot["taskId"] == receipt["taskId"]
    assert snapshot["status"] == "succeeded"
    assert client.get(snapshot["result"]["media"][0]["url"]).content == b"batch-generated-image"
    assert sum(method == "POST" for method, _ in calls) == 1


def test_repeated_image_references_are_released_before_provider_calls(client, monkeypatch):
    calls = []
    closed_uploads = []
    original_close = UploadFile.close
    pixels = random.Random(42).randbytes(1536 * 1024 * 3)
    with Image.frombytes("RGB", (1536, 1024), pixels) as image, BytesIO() as buffer:
        image.save(buffer, format="PNG")
        png = buffer.getvalue()
    encoded_output = base64.b64encode(png).decode("ascii")

    async def record_close(upload):
        await original_close(upload)
        closed_uploads.append(upload.file.closed)

    async def upstream(request):
        path = request.url.path
        calls.append(path)
        round_no = (len(calls) + 1) // 2
        assert closed_uploads == [True] * round_no
        if path.endswith("/batches"):
            assert request.headers["content-type"] == "application/json"
            data = json.loads(await request.aread())
            assert base64.b64decode(data["items"][0]["reference_images"][0]["data"]) == png
            return httpx.Response(404, json={"error": {"code": "BATCH_IMAGE_DISABLED"}})
        assert path.endswith("/edits")
        assert png in await request.aread()
        return httpx.Response(200, json={"data": [{"b64_json": encoded_output}]})

    monkeypatch.setattr(UploadFile, "close", record_close)
    original_client = httpx.AsyncClient
    monkeypatch.setattr(creator_api.httpx, "AsyncClient",
        lambda *args, **kwargs: original_client(*args, transport=httpx.MockTransport(upstream), **kwargs))
    reference = png
    results = []
    for index in range(6):
        submitted = client.post("/api/creator/images", data={
            "prompt": "沿用上一轮的构图", "requestId": f"repeat-image-{index}",
        }, files={"referenceImages": ("reference.png", reference, "image/png")})
        assert submitted.status_code == 202
        receipt = submitted.json()
        snapshot = client.get(f"/api/creator/tasks/{receipt['taskId']}").json()
        assert snapshot["status"] == "succeeded"
        results.append(snapshot["result"]["media"][0]["url"])
        reference = client.get(results[-1]).content
        assert reference == png

    earlier_image = client.get(results[0], headers={"Range": "bytes=0-31"})
    assert earlier_image.status_code == 206
    assert earlier_image.content == png[:32]
    assert client.get("/api/creator/settings").status_code == 200
    assert calls == ["/v1/images/batches", "/v1/images/edits"] * 6


def test_old_90_second_timeouts_are_not_reported_as_retryable_failures(client, monkeypatch):
    async def forbidden(*args, **kwargs):
        raise AssertionError("Recovery must not submit any provider call")

    monkeypatch.setattr(creator_api, "_upstream_request", forbidden)
    creator_api._write_local_image_job("legacy-timeout", {
        "status": "failed", "progress": 100, "imageCount": 0,
        "error": "SRAI 请求超时。若任务创建请求超时，请先检查服务商任务记录，避免重复提交。",
        "createdAt": "2026-11-17T11:31:59Z", "updatedAt": "2026-11-17T11:33:30Z",
    })
    snapshot = client.get("/api/creator/tasks/imglocal:legacy-timeout:1").json()
    assert snapshot["status"] == "awaiting_provider"
    assert snapshot["progress"] == 0
    assert snapshot["createdAt"] == "2026-11-17T11:31:59Z"
    assert snapshot["result"] is None


def test_worker_restart_marks_unresolved_sync_job_unknown_without_resubmitting(client):
    creator_api._write_local_image_job("interrupted-job", {
        "status": "running", "progress": 0, "workerPid": os.getpid() + 1,
        "imageCount": 0, "requestedCount": 1,
    })
    response = client.get("/api/creator/tasks/imglocal:interrupted-job:1").json()
    assert response["status"] == "awaiting_provider"
    assert "重启" in response["message"]


@pytest.mark.parametrize("exception, expected_state", [(httpx.ReadTimeout, "uncertain"), (httpx.WriteTimeout, "uncertain"), (httpx.ConnectTimeout, "rejected")])
def test_transport_timeout_preserves_acceptance_certainty(monkeypatch, exception, expected_state):
    async def handler(request):
        raise exception("private key must never be reflected image-secret-test", request=request)

    original = httpx.AsyncClient
    monkeypatch.setattr(creator_api.httpx, "AsyncClient", lambda *a, **kw: original(*a, transport=httpx.MockTransport(handler), **kw))
    with pytest.raises(HTTPException) as raised:
        asyncio.run(creator_api._upstream_request("POST", "/images/generations", "image-secret-test", json_body={}))
    assert raised.value.status_code == 504
    assert raised.value.headers["X-Creator-Submission-State"] == expected_state
    assert "image-secret-test" not in raised.value.detail
