"""Yingjie Creator standalone API and workbench."""
from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from mvp.creator_assets import CreatorStaticFiles
from mvp.paths import creator_data_dir, resource_root
from mvp.services.creator_api import _require_local, router as creator_router
from mvp.services.design_briefs import router as brief_router


def create_app() -> FastAPI:
    dist = resource_root() / "creator" / "dist"
    app = FastAPI(title="映界 Creator", version="0.1.0")
    app.include_router(creator_router)
    app.include_router(brief_router)

    @app.get("/api/v1/health", tags=["system"])
    def health():
        return {"status": "ok", "service": "yingjie-creator", "version": app.version}

    @app.get("/", include_in_schema=False)
    def index(request: Request):
        if not (dist / "index.html").is_file():
            raise HTTPException(503, "前端未构建。请在 creator 目录执行 npm ci 和 npm run build。")
        suffix = f"?{request.url.query}" if request.url.query else ""
        return RedirectResponse(f"/creator/{suffix}")

    @app.get("/imports/dreamina/{path:path}", include_in_schema=False)
    async def canvas_import(request: Request, path: str):
        _require_local(request)
        for directory in (creator_data_dir() / "imports" / "dreamina", dist / "imports" / "dreamina"):
            if directory.is_dir():
                try:
                    return await StaticFiles(directory=directory).get_response(path, request.scope)
                except HTTPException as error:
                    if error.status_code != 404:
                        raise
        raise HTTPException(404, "画布文件尚未导入。")
    # Assets are served at both the Creator and sample prefixes used by existing workspaces.
    app.mount("/creator", CreatorStaticFiles(directory=dist, html=True, check_dir=False), name="creator")
    app.mount("/samples", StaticFiles(directory=dist / "samples", check_dir=False), name="samples")
    return app


app = create_app()
