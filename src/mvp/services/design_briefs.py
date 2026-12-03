"""Store versioned design briefs delivered to Creator by enterprise clients."""
from __future__ import annotations

import json
import os
import re
import tempfile
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from mvp.paths import creator_data_dir
from mvp.services.creator_api import _require_local

router = APIRouter(tags=["enterprise design briefs"])
_RUN_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")
_MAX_BYTES = 128 * 1024


class DesignDirection(BaseModel):
    model_config = ConfigDict(extra="allow")

    culture_ip: str = Field(max_length=500)
    prototype_id: str = Field(max_length=160)
    product: str = Field(max_length=300)
    product_value: str = Field(max_length=160)
    style: str = Field(max_length=300)
    style_value: str = Field(max_length=160)
    origin: str = Field(max_length=160)


class DesignBrief(BaseModel):
    model_config = ConfigDict(extra="allow")

    schema_version: str | int
    run_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,100}$")
    synthetic: bool
    availability: str | None = None
    revision: str | int | None = None
    direction: DesignDirection
    research_inputs: list[dict[str, Any]]
    evidence_mapping: list[dict[str, Any]]
    conflicts: list[str | dict[str, Any]]
    workflow: list[dict[str, Any]]
    image_prompt: str = Field(max_length=3800)


class BriefEnvelope(BaseModel):
    design_brief: DesignBrief


def _brief_path(run_id: str):
    if not _RUN_ID.fullmatch(run_id):
        raise HTTPException(400, "设计简报编号无效。")
    return creator_data_dir() / "design-briefs" / f"{run_id}.json"


@router.put("/api/creator/v1/design-briefs/{run_id}", response_model=BriefEnvelope, response_model_exclude_unset=True)
async def register_design_brief(run_id: str, request: Request):
    _require_local(request)
    path = _brief_path(run_id)
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > _MAX_BYTES:
            raise HTTPException(413, "设计简报过长。")
        data.extend(chunk)
    try:
        envelope = BriefEnvelope.model_validate_json(data)
    except ValidationError:
        raise HTTPException(422, "设计简报格式无效，请参照 DesignBrief 模型。") from None
    if envelope.design_brief.run_id != run_id:
        raise HTTPException(409, "设计简报编号与地址不匹配。")
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=path.parent, prefix=".brief-")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as output:
            output.write(envelope.model_dump_json(exclude_unset=True))
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
    return envelope


@router.get("/api/creator/v1/design-briefs/{run_id}", response_model=BriefEnvelope, response_model_exclude_unset=True)
def read_design_brief(run_id: str, request: Request):
    _require_local(request)
    try:
        return BriefEnvelope.model_validate(json.loads(_brief_path(run_id).read_bytes()))
    except FileNotFoundError:
        raise HTTPException(404, "设计简报尚未登记。") from None
