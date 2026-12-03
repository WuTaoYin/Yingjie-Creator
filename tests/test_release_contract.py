from __future__ import annotations

import base64
from io import BytesIO

from fastapi.testclient import TestClient
import httpx
from PIL import Image
import pytest

from mvp.app import app
from mvp.services import creator_api


@pytest.fixture
def local(tmp_path, monkeypatch):
    monkeypatch.setenv("CREATOR_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(creator_api, "SETTINGS_PATH", tmp_path / "creator_srai.json")
    for kind in ("IMAGE", "IMAGE_EDIT", "TEXT", "VIDEO"):
        for item in ("API_KEY", "BASE_URL", "MODEL"):
            monkeypatch.delenv(f"CREATOR_{kind}_{item}", raising=False)
    monkeypatch.delenv("CREATOR_IMAGE_PROTOCOL", raising=False)
    return TestClient(app)


def test_empty_instance_has_health_and_no_secrets(local):
    assert local.get("/api/v1/health").json()["status"] == "ok"
    settings = local.get("/api/creator/settings").json()
    assert not any(settings[f"{kind}Configured"] for kind in ("image", "video", "text", "imageEdit"))
    assert local.get("/api/creator/v1/design-briefs/not-registered").status_code == 404
    assert set(path for path in local.get("/openapi.json").json()["paths"] if path.startswith("/api/v1/")) == {"/api/v1/health"}
    assert local.post("/api/creator/screenplays", json={"title": "收纳盒"}).status_code == 503
    assert not creator_api.SETTINGS_PATH.exists()


def test_settings_set_keep_clear_and_external_override(local, monkeypatch):
    route = "/api/creator/settings"
    key = "dummy-provider-secret-use-in-test"
    created = local.put(route, json={
        "textApiKey": key, "textBaseUrl": "https://models.example.test/v1/", "textModel": "model-1",
    })
    assert created.status_code == 200
    assert created.json()["textBaseUrl"] == "https://models.example.test/v1"
    assert created.json()["textConfigured"]
    assert key not in created.text
    assert local.put(route, json={"textApiKey": ""}).json()["textConfigured"]
    invalid = local.put(route, json={"videoBaseUrl": f"https://example.test/{key}"})
    assert invalid.status_code == 400 and key not in invalid.text
    assert not local.put(route, json={"textApiKey": None}).json()["textConfigured"]
    monkeypatch.setenv("CREATOR_TEXT_API_KEY", "dummy-from-environment")
    saved = local.get(route)
    assert saved.json()["environmentKeys"] == ["text"]
    assert saved.json()["textConfigured"]
    assert "dummy-from-environment" not in saved.text


def test_enterprise_token_and_brief_remain_bound_to_the_requested_run(local, monkeypatch):
    token = "test-token-" * 4
    monkeypatch.setenv("CREATOR_API_TOKEN", token)
    remote = TestClient(app, base_url="https://creator.example.test", client=("192.0.2.1", 50000))
    url = "/api/creator/v1/design-briefs/run-123"
    brief = {"design_brief": {
        "schema_version": 1, "run_id": "run-123", "synthetic": True,
        "direction": dict.fromkeys(
            ("culture_ip", "prototype_id", "product", "product_value", "style", "style_value", "origin"), "demo",
        ),
        "research_inputs": [], "evidence_mapping": [], "conflicts": [],
        "workflow": [], "image_prompt": "使用合成参考图",
    }}
    assert remote.put(url, json=brief).status_code == 403
    authorized = {"Authorization": f"Bearer {token}"}
    assert remote.put(url, json=brief, headers=authorized).status_code == 200
    assert local.get(url).json()["design_brief"]["image_prompt"] == "使用合成参考图"
    assert remote.get(url, headers=authorized).status_code == 200
    assert remote.put(url.replace("run-123", "run-456"), json=brief, headers=authorized).status_code == 409
    assert remote.put("/api/creator/settings", json={"textApiKey": "remote-write"}, headers=authorized).status_code == 403
    brief["design_brief"].update(image_prompt="", research_selected="收纳盒")
    brief["design_brief"]["direction"]["status"] = "needs_direction"
    pending = remote.put(url, json=brief, headers=authorized)
    assert pending.status_code == 200
    assert pending.json() == brief
    assert local.get(url).json() == brief
    persisted = local.get(url).json()["design_brief"]
    assert persisted["research_selected"] == "收纳盒"
    assert persisted["direction"]["status"] == "needs_direction"
    assert persisted["image_prompt"] == ""


def test_custom_image_provider_uses_openai_generation_and_persists_receipt(local, monkeypatch):
    local.put("/api/creator/settings", json={
        "imageBaseUrl": "https://images.example.test/v1", "imageModel": "custom-model",
        "imageApiKey": "dummy-image-provider-test",
    })
    image = BytesIO()
    Image.new("RGB", (32, 32)).save(image, format="PNG")
    encoded = base64.b64encode(image.getvalue()).decode("ascii")
    sent = []

    async def provider(method, path, key, **options):
        sent.append((method, path, key))
        assert options["json_body"]["model"] == "custom-model"
        return httpx.Response(200, json={"data": [{"b64_json": encoded}]})

    monkeypatch.setattr(creator_api, "_upstream_request", provider)
    submitted = local.post("/api/creator/images", data={"requestId": "release-smoke", "prompt": "合成预览"})
    assert submitted.status_code == 202
    receipt = local.get("/api/creator/image-requests/release-smoke").json()
    assert receipt["status"] == "succeeded"
    assert sent == [("POST", "/images/generations", "dummy-image-provider-test")]
