# Yingjie Creator

### Creative workbench starter framework for enterprise AIGC agents

[简体中文](README.md)

Yingjie Creator is a starter framework for enterprise AIGC agents and AI creative workbenches. It supports AI image generation, image editing, product visual design, AI storyboarding, shot-by-shot video workflows, and generative media production for brand design, cultural products, exhibits, and short-form video. Teams can organize design briefs and references, compare generated concepts, and turn a story into an editable shot plan. Developers can connect their own providers and integrate the workbench with existing enterprise systems.

**Project scope:** This repository provides only the basic workbench framework for further development and enterprise integration. It is not a complete, ready-to-use enterprise product. Before production use, adapt and validate the models, access controls, data isolation, job orchestration, deployment, and operations for your specific business.

Source code is available for non-commercial use. Commercial use requires written permission from the author. [Project license](LICENSE) · [WuTaoYin](https://github.com/WuTaoYin)

## Workflows

| Workspace | What it does | Requirements |
| --- | --- | --- |
| Image and product design | Generate from text or reference images, compare candidates, select a design, and create color turnaround sheets and monochrome line drawings | Image generation provider |
| Image editing | Crop, rotate, flip, adjust colors, and paint masks. Submit generative retouching, inpainting, or outpainting | Local pixel editing runs in the browser. Generative edits require an Images Edits compatible provider |
| Screenplay and storyboard | Generate a screenplay, turn scenes into editable shots, then adjust timing, camera directions, and references | Screenplay generation uses the text provider. Storyboard conversion runs locally |
| Shot-by-shot video and delivery | Select or generate first frames, submit each shot separately, preview and download results, trim clips, add transitions and audio, and export MP4 | Image and video providers for generation. FFmpeg and FFprobe for assembly |
| Infinite canvas and asset library | Import media, connect text and media nodes, extract first or last frames, and export workspace JSON | Organization and editing are local. Generative nodes use configured providers |
| Enterprise briefs | Import JSON or register a brief via the Creator API, review its source and evidence, then apply it in the image workspace | Standalone local import or an external enterprise client |

Image assistance can help turn a request into an editable prompt. With a vision-capable text model configured, the workbench can derive prompts from reference images, merge instructions, and recommend shared scene references. You can open the bundled synthetic examples by selecting them in the interface. Generation uses the active project's inputs and providers.

## Current scope

- **Creative Agent** uses local templates to produce editable storyboard drafts and export them. The short-drama, motion-design, and cultural-product studios prepare briefs and pending task records. Developers can use these entry points to connect their own reasoning, orchestration, and specialist generation services.
- **Automatic segmentation and background removal** require a separate model adapter. The image workspace supports hand-painted masks and sends them to a compatible image editing provider for inpainting.
- **Dreamina** canvas import reads locally prepared snapshots. Generating through Dreamina requires a separately installed official CLI and an account signed in on the host.

## Install and run

Use Python 3.12 or 3.13 and Node.js 24 LTS with npm. Put FFmpeg and FFprobe on PATH for video assembly or media tests. The workspace and synthetic examples open without provider keys.

From the repository root, create a virtual environment and build the UI. On macOS or Linux, replace the virtual environment interpreter in this PowerShell example with `.venv/bin/python`.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm --prefix creator ci
npm --prefix creator run build
.\.venv\Scripts\python.exe start.py
```

Open the workbench and use **接口设置** (API settings) to enter the base URL, key, and model ID for each provider you need. The backend stores provider keys and the browser receives configuration status. Process environment variables take precedence over UI settings. [Local workbench](http://127.0.0.1:5198/) · [Environment template](.env.example)

The browser stores the workspace in IndexedDB. Use **接口设置 → 导出项目 JSON** to back up the workspace. Provider keys are stored in `creator_srai.json` under the data directory, alongside generated files, task receipts, and enterprise briefs. The default is `%LOCALAPPDATA%\YingjieCreatorOSS` on Windows and `${XDG_DATA_HOME:-$HOME/.local/share}/yingjie-creator` on Linux and macOS. Set `CREATOR_DATA_DIR` to use another location.

## Enterprise integration and development

- **Provider adapters.** Implemented contracts cover Chat Completions text and vision, Images generation and masked editing, and asynchronous video submission, status, and content. Automatic background removal, segmentation, and dedicated generation services for the studios need additional adapters. [Provider protocols](docs/integrations.md#api-and-provider-protocols)
- **Enterprise API.** Register a brief, submit a generation, poll status, or download media. Creator binds to loopback by default. Remote service clients authenticate with a server-side bearer token. Shared deployments require an enterprise gateway, identity and data isolation, and job orchestration. [Integration guide](docs/integrations.md#english) · [Local OpenAPI](http://127.0.0.1:5198/docs)
- **Extension points.** The React workbench, workflow code, and client contracts live in `creator/src`. The FastAPI routes, provider logic, and media jobs live in `src/mvp/services`. Start the backend with `start.py`, then run `npm --prefix creator run dev` for front-end hot reload. Set `CREATOR_API_TARGET` to choose another development backend.

```sh
python -m pip install -r requirements-dev.txt
python -m pytest -q
npm --prefix creator test
npm --prefix creator run build
```

Third-party npm dependencies and fonts keep their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md). Bundled examples use synthetic assets. [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)
