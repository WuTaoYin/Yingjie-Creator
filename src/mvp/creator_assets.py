"""Serve the existing Creator build beside research without sharing asset names."""
from pathlib import Path
import re

from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles


class CreatorStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        # Vite's standalone build uses root-relative references. Rewrite only
        # its entry document; the original build and review /assets stay intact.
        if path in {"", ".", "index.html"}:
            entry = Path(self.directory) / "index.html"
            if not entry.is_file():
                return HTMLResponse("创作页面尚未构建，请在 creator 中执行 npm run build。", status_code=503)
            source = entry.read_text("utf-8")
            source = re.sub(r'((?:src|href)=["\x27])/(assets/|favicon\.svg|liquid-nav\.js)',
                            r'\1/creator/\2', source)
            return HTMLResponse(source, headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})
        return await super().get_response(path, scope)

    async def check_config(self):
        # The application can serve research before the optional UI is built.
        # Its entry response explains the missing build rather than stopping
        # every other route at startup.
        if Path(self.directory).is_dir():
            await super().check_config()
