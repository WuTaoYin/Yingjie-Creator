from __future__ import annotations

import base64
from io import BytesIO

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mvp.app import app
from mvp.services import creator_api


def _png(width: int, height: int, mode: str = "RGB", color=(30, 80, 120)) -> bytes:
    output = BytesIO()
    Image.new(mode, (width, height), color).save(output, format="PNG")
    return output.getvalue()


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(creator_api, "SETTINGS_PATH", tmp_path / "creator_srai.json")
    monkeypatch.setattr(creator_api, "_read_settings", lambda: {
        "image_edit_api_key": "edit-secret-test",
        "image_edit_base_url": "https://images.example.test/v1",
        "image_edit_model": "gpt-image-edit-test",
    })
    return TestClient(app)


def _submit(client, operation="edit", image=None, mask=None, **fields):
    data = {"operation": operation, "prompt": "保留器物造型，改为青玉质感", "requestId": "image-edit-request", **fields}
    files = [("sourceImage", ("source.png", image or _png(512, 512), "image/png"))]
    if mask is not None:
        files.append(("mask", ("mask.png", mask, "image/png")))
    return client.post("/api/creator/image-edits", data=data, files=files)


def test_openai_compatible_edit_stores_png_and_uses_separate_configured_endpoint(client, monkeypatch):
    generated = _png(384, 384, "RGBA", (20, 160, 100, 255))
    calls = []

    async def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(generated).decode()}]}, headers={"x-request-id": "edit-upstream-1"})

    original_client = httpx.AsyncClient
    monkeypatch.setattr(creator_api.httpx, "AsyncClient", lambda *args, **kwargs: original_client(*args, transport=httpx.MockTransport(handler), **kwargs))
    response = _submit(client, outputWidth="768", outputHeight="768")

    assert response.status_code == 202
    receipt = response.json()
    snapshot = client.get(f"/api/creator/tasks/{receipt['taskId']}").json()
    assert receipt["status"] == "queued"
    assert snapshot["status"] == "succeeded"
    assert snapshot["operation"] == "image-edit"
    assert calls[0].url == "https://images.example.test/v1/images/edits"
    assert calls[0].headers["authorization"] == "Bearer edit-secret-test"
    assert calls[0].headers["idempotency-key"] == "creator-" + receipt["taskId"].split(":")[1] + "-edit"
    body = calls[0].content.decode("utf-8", errors="ignore")
    assert 'name="model"' in body and "gpt-image-edit-test" in body
    assert 'name="prompt"' in body and "保留器物造型" in body
    assert 'name="size"' in body and "768x768" in body
    assert 'name="response_format"' in body and "b64_json" in body
    assert 'name="image"; filename="source.png"' in body
    assert "Content-Type: image/png" in body
    media = snapshot["result"]["media"][0]
    downloaded = client.get(media["url"])
    assert downloaded.status_code == 200
    assert downloaded.headers["content-type"] == "image/png"
    with Image.open(BytesIO(downloaded.content)) as image:
        assert image.size == (384, 384)
        assert image.mode == "RGBA"


def test_inpaint_requires_matching_transparent_png_mask(client, monkeypatch):
    calls = []

    async def upstream(*args, **kwargs):
        calls.append((args, kwargs))
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(_png(512, 512)).decode()}]})

    monkeypatch.setattr(creator_api, "_image_edit_upstream_request", upstream)
    missing = _submit(client, operation="inpaint")
    assert missing.status_code == 400
    assert "需要蒙版" in missing.json()["detail"]

    opaque_mask = _submit(client, operation="inpaint", mask=_png(512, 512))
    assert opaque_mask.status_code == 400
    assert "透明通道" in opaque_mask.json()["detail"]

    mismatch_mask = _submit(client, operation="inpaint", requestId="different-mask", mask=_png(256, 256, "RGBA", (0, 0, 0, 0)))
    assert mismatch_mask.status_code == 400
    assert "尺寸" in mismatch_mask.json()["detail"]

    transparent_mask = _png(512, 512, "RGBA", (0, 0, 0, 0))
    success = _submit(client, operation="inpaint", requestId="valid-mask", mask=transparent_mask)
    assert success.status_code == 202
    assert calls[0][1]["files"][1][0] == "mask"


def test_outpaint_builds_transparent_canvas_and_mask_before_provider_call(client, monkeypatch):
    observed = {}

    async def upstream(base_url, key, *, data, files, idempotency_key):
        observed.update(data=data, files=files)
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(_png(768, 768)).decode()}]})

    monkeypatch.setattr(creator_api, "_image_edit_upstream_request", upstream)
    response = _submit(client, operation="outpaint", requestId="outpaint-1", outputWidth="768", outputHeight="768", image=_png(512, 512))

    assert response.status_code == 202
    snapshot = client.get(f"/api/creator/tasks/{response.json()['taskId']}").json()
    assert snapshot["operation"] == "image-outpaint"
    assert observed["data"]["size"] == "768x768"
    assert "自然向外扩展" in observed["data"]["prompt"]
    assert [item[0] for item in observed["files"]] == ["image", "mask"]
    with Image.open(BytesIO(observed["files"][0][1][1])) as canvas, Image.open(BytesIO(observed["files"][1][1][1])) as mask:
        assert canvas.size == mask.size == (768, 768)
        assert canvas.getpixel((20, 20))[3] == 0
        assert canvas.getpixel((384, 384))[3] == 255
        assert mask.getpixel((20, 20))[3] == 0
        assert mask.getpixel((384, 384))[3] == 255


def test_upstream_rejection_or_invalid_base64_never_marks_image_as_succeeded(client, monkeypatch):
    async def rejected(*args, **kwargs):
        return httpx.Response(400, json={"error": {"message": "provider detail"}})

    monkeypatch.setattr(creator_api, "_image_edit_upstream_request", rejected)
    rejection = _submit(client, requestId="rejected-edit")
    assert rejection.status_code == 202
    rejected_snapshot = client.get(f"/api/creator/tasks/{rejection.json()['taskId']}").json()
    assert rejected_snapshot["status"] == "failed"
    assert rejected_snapshot["result"] is None
    assert "provider detail" not in rejected_snapshot["error"]

    async def invalid(*args, **kwargs):
        return httpx.Response(200, json={"data": [{"b64_json": "not-base64!"}]})

    monkeypatch.setattr(creator_api, "_image_edit_upstream_request", invalid)
    malformed = _submit(client, requestId="invalid-edit")
    assert malformed.status_code == 202
    malformed_snapshot = client.get(f"/api/creator/tasks/{malformed.json()['taskId']}").json()
    assert malformed_snapshot["status"] != "succeeded"
    assert malformed_snapshot["result"] is None
    assert client.get(f"/api/creator/tasks/{malformed.json()['taskId']}/content").status_code == 409


@pytest.mark.parametrize("value", [
    "ftp://images.example.test/v1", "https://user:pass@images.example.test/v1",
    "https://images.example.test/v1?token=secret", "https://images.example.test/v1/../admin",
])
def test_image_edit_base_url_rejects_unsafe_or_invalid_shapes(value):
    with pytest.raises(ValueError):
        creator_api._validate_image_edit_base_url(value)

