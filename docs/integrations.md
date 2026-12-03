# 企业系统接入映界 Creator

[English](#english)

## 运行边界

默认监听 127.0.0.1:5198，允许操作员在本机管理供应商设置。后端客户端调用生成、任务和简报 API 时，可在服务端配置 CREATOR_API_TOKEN，并发送 Authorization: Bearer 令牌。监听非本机地址时，启动器要求至少 32 字符的令牌。读取和修改供应商设置只允许本机操作员，API 令牌不能远程写入供应商密钥。生产环境可在企业网关终止 HTTPS、接入身份管理、审计请求并设置限额。

当前实例使用共享的端点配置与任务目录，工作区由浏览器维护，任务回执落盘。多部门或外部客户需要分别部署并隔离数据目录。共享部署需连接租户级权限和存储，长任务需连接工作队列和重启恢复机制。

## 设计简报

企业品牌、内容制作或项目管理系统向 PUT /api/creator/v1/design-briefs/{run_id} 发送简报对象，也可通过 GET /api/creator/v1/design-briefs/{run_id} 读取已登记内容。

    {
      "design_brief": {
        "schema_version": "1",
        "run_id": "demo-brief",
        "synthetic": true,
        "revision": "1",
        "direction": {
          "culture_ip": "几何设计",
          "prototype_id": "demo-prototype-1",
          "product": "桌面收纳器",
          "product_value": "designer-toy",
          "style": "简洁",
          "style_value": "",
          "origin": "user_proposed"
        },
        "research_inputs": [],
        "evidence_mapping": [],
        "conflicts": [],
        "workflow": [],
        "image_prompt": "参考收纳器原型，保留圆角与开口，提供三种配色方案。"
      }
    }

编号允许字母、数字、下划线和短横线，最大长度 100。简报正文上限 128 KiB。打开 /creator/?design_brief=demo-brief&view=image，点击 **应用设计方向**。也可以在 **接口设置 → 导入设计简报 JSON** 上传文件。无法映射至本机选项的产品、风格和原型仍显示在简报里，可手动选择本机参考。使用同一编号重新 PUT 可更新简报。

可以先发送等待补充设计方向的简报。映界会显示已附的依据，企业系统提交 image_prompt 后可将其应用到创作。

## 生成与任务生命周期

| 方法和路径 | 用途 |
| --- | --- |
| GET /api/creator/settings | 查看通道、模型和状态 |
| PUT /api/creator/settings | 本机配置。密钥字段省略或传空字符串保留，传 null 清除 |
| GET /api/creator/models/{kind} | 读取 image、video、text 模型目录 |
| POST /api/creator/screenplays | 创建剧本 |
| POST /api/creator/storyboards | 将已有剧本映射为分镜 |
| POST /api/creator/prompt-optimizations | 整理和优化图片或视频提示词 |
| POST /api/creator/reference-reversals | 分析单张参考图并反推提示词 |
| POST /api/creator/prompt-fusions | 根据文字方向、视觉分析和参考图融合提示词 |
| POST /api/creator/reference-recommendations | 按逐镜描述和候选参考图推荐共用场景图 |
| POST /api/creator/images | 生成图片，可带参考图和 requestId |
| POST /api/creator/image-edits | 蒙版修图和扩图 |
| GET /api/creator/image-requests/{request_id} | 查看图像请求回执 |
| POST /api/creator/image-to-video | 按首帧或参考图生成视频 |
| POST /api/creator/videos/assemble | 裁剪、混音、合成片段 |
| GET /api/creator/tasks/{task_id} | 读取任务状态和结果 |
| GET /api/creator/tasks/{task_id}/content | 同源读取生成媒体 |

剧本、提示词优化、图片反推、提示词融合和场景参考推荐需要文本通道的 POST /chat/completions。参考图反推、带图融合和场景推荐还要求所选文本模型支持视觉输入。图片在 SRAI 默认地址优先使用 /images/batches，自定义地址默认使用 /images/generations，参考图和图片编辑使用 /images/edits。图片同步结果需要返回 b64_json。可在服务端设置 CREATOR_IMAGE_PROTOCOL 为 srai 或 openai，显式指定使用批量或同步协议。视频需要 POST /videos、GET /videos/{id} 和 GET /videos/{id}/content。背景移除与自动主体分割没有对应的服务端端点。企业自有模型可按需实现这些协议或添加适配器。

供应商密钥由本机接口设置保存到 `creator_srai.json`。默认目录为 Windows `%LOCALAPPDATA%\YingjieCreatorOSS`，macOS 和 Linux `${XDG_DATA_HOME:-$HOME/.local/share}/yingjie-creator`。进程环境变量可覆盖保存的通道设置。参见 [环境变量模板](../.env.example)。`GET /api/creator/settings` 返回配置状态和非密钥字段，不返回密钥原文。设置读取可通过 loopback 或服务端 Bearer 令牌访问，设置写入只允许 loopback 上的本机操作员。

配置状态表示本地保存了相应凭据和参数，不验证供应商连通性或生成权限。图片、视频和文本状态标志检查密钥是否存在；图片编辑状态还要求 Base URL 和模型 ID。要验证接入，应通过模型目录请求或实际工作流调用相应服务。

| 配置项 | 环境变量 |
| --- | --- |
| 服务端访问令牌与数据目录 | `CREATOR_API_TOKEN`, `CREATOR_DATA_DIR` |
| 图片生成 | `CREATOR_IMAGE_API_KEY`, `CREATOR_IMAGE_BASE_URL`, `CREATOR_IMAGE_MODEL`, `CREATOR_IMAGE_PROTOCOL` |
| 图片编辑 | `CREATOR_IMAGE_EDIT_API_KEY`, `CREATOR_IMAGE_EDIT_BASE_URL`, `CREATOR_IMAGE_EDIT_MODEL` |
| 视频生成 | `CREATOR_VIDEO_API_KEY`, `CREATOR_VIDEO_BASE_URL`, `CREATOR_VIDEO_MODEL` |
| 文本和视觉模型 | `CREATOR_TEXT_API_KEY`, `CREATOR_TEXT_BASE_URL`, `CREATOR_TEXT_MODEL` |

上游是否受理不明确时，可用已有回执确认状态。视频合成在服务主机的 FFmpeg 中运行，适合本机项目或有请求配额的企业工作节点。

## 即梦画布快照

将自有快照放在 CREATOR_DATA_DIR/imports/dreamina/<UUID>/canvas.json，媒体置于同一目录下。快照使用 /imports/dreamina/<UUID>/… 本地媒体路径。仓库中的合成快照可用作结构样例。访问 /creator/?view=video&dreamina=<UUID> 加载项目。即梦 CLI 生成需要在运行主机安装官方 CLI 并登录。

## English

### Deployment and authentication

The default bind address is `127.0.0.1:5198`. Set `CREATOR_API_TOKEN` to a secret with at least 32 characters for machine clients and send it as `Authorization: Bearer <token>` when calling generation, task, or design-brief APIs. The launcher requires this setting before binding to a non-loopback address. Provider credentials can be changed from the local settings UI. Settings reads allow loopback or bearer authentication, while settings writes require a local operator. Automated deployments can inject provider values as process environment variables. [Environment template](../.env.example)

The Creator instance uses one provider configuration and data directory. For shared deployments, put an enterprise gateway in front of the API and provide authentication, request limits, audit logs, and tenant isolation. Separate instances and data directories can isolate smaller teams. An external queue and explicit restart reconciliation are extension points for long-running jobs.

### Enterprise design briefs

Register a brief with `PUT /api/creator/v1/design-briefs/{run_id}` and retrieve it with the corresponding GET route. Use the JSON structure above. Brief IDs support up to 100 letters, digits, underscores, or hyphens. The maximum request body is 128 KiB. The ID in the URI must match `design_brief.run_id`. Re-submit the same ID to update it.

Open `/creator/?design_brief=<run_id>&view=image` to review the brief. You can also import its JSON file in the settings UI. Apply the direction when the brief includes a usable `image_prompt`. If an external prototype, product, or style is absent from the local choices, select local references manually.

| Method and path | Operation |
| --- | --- |
| `PUT /api/creator/v1/design-briefs/{run_id}` | Register or replace a brief |
| `GET /api/creator/v1/design-briefs/{run_id}` | Retrieve a registered brief |

### API and provider protocols

| Creator API | Operation |
| --- | --- |
| `GET /api/creator/settings` | Read provider status without secrets |
| `PUT /api/creator/settings` | Save settings on loopback. Omit a key or send an empty string to keep it. Send null to clear it |
| `GET /api/creator/models/{kind}` | List image, video, or text models |
| `POST /api/creator/screenplays` | Generate a screenplay |
| `POST /api/creator/storyboards` | Convert screenplay scenes into shots locally |
| `POST /api/creator/prompt-optimizations` | Optimize an image or video prompt |
| `POST /api/creator/reference-reversals` | Analyze one reference image and derive a prompt |
| `POST /api/creator/prompt-fusions` | Fuse a direction with text and visual references |
| `POST /api/creator/reference-recommendations` | Recommend a shared scene reference for storyboard shots |
| `POST /api/creator/images` | Submit image generation with optional reference images and request ID |
| `POST /api/creator/image-edits` | Send masked editing or outpainting work |
| `GET /api/creator/image-requests/{request_id}` | Read the local image submission receipt |
| `POST /api/creator/image-to-video` | Submit video generation with a first frame or references |
| `POST /api/creator/videos/assemble` | Trim, mix, and assemble local clips with FFmpeg |
| `GET /api/creator/tasks/{task_id}` | Read task state and result references |
| `GET /api/creator/tasks/{task_id}/content` | Download result media |

Text providers implement `POST /chat/completions` for screenplay generation, prompt optimization, reference analysis, fusion, and recommendation. Image-based analysis needs vision support. Image generation uses `/images/batches` on the default SRAI address or `/images/generations` for custom addresses. Requests with reference images and image edits use `/images/edits`. Synchronous generation expects `b64_json`. Set `CREATOR_IMAGE_PROTOCOL` to `srai` or `openai` to select the mode explicitly. Video providers implement `POST /videos`, `GET /videos/{id}` and `GET /videos/{id}/content`. Automatic background removal and subject segmentation do not have service endpoints in this version. Check the running app's OpenAPI schema for request and result shapes. [Local OpenAPI](http://127.0.0.1:5198/docs)

Provider keys are saved locally in `creator_srai.json` under the data directory. The default is `%LOCALAPPDATA%\YingjieCreatorOSS` on Windows and `${XDG_DATA_HOME:-$HOME/.local/share}/yingjie-creator` on Linux and macOS. Process environment variables override saved settings. `GET /api/creator/settings` returns configuration status and non-secret values, never key contents. Settings reads accept loopback or bearer authentication. Settings writes are restricted to a local operator. [Environment template](../.env.example)

Configuration status indicates that local credentials and parameters are present. It does not verify provider connectivity or permission to generate. The image, video, and text flags check for a key. Image-edit status also requires a base URL and model ID. Validate an integration with model discovery or a request through its workflow.

| Configuration | Environment variables |
| --- | --- |
| Server token and data directory | `CREATOR_API_TOKEN`, `CREATOR_DATA_DIR` |
| Image generation | `CREATOR_IMAGE_API_KEY`, `CREATOR_IMAGE_BASE_URL`, `CREATOR_IMAGE_MODEL`, `CREATOR_IMAGE_PROTOCOL` |
| Image editing | `CREATOR_IMAGE_EDIT_API_KEY`, `CREATOR_IMAGE_EDIT_BASE_URL`, `CREATOR_IMAGE_EDIT_MODEL` |
| Video generation | `CREATOR_VIDEO_API_KEY`, `CREATOR_VIDEO_BASE_URL`, `CREATOR_VIDEO_MODEL` |
| Text and vision model | `CREATOR_TEXT_API_KEY`, `CREATOR_TEXT_BASE_URL`, `CREATOR_TEXT_MODEL` |

Use the existing receipt to check whether an upstream provider accepted an ambiguous image submission before resubmitting it. FFmpeg video assembly runs on the host and operates on the clips provided with the request.

### Dreamina snapshots

Put an exported snapshot at `CREATOR_DATA_DIR/imports/dreamina/<UUID>/canvas.json` and store media in the same project directory. Reference local media through `/imports/dreamina/<UUID>/…`. Load the snapshot with `/creator/?view=video&dreamina=<UUID>`. The bundled synthetic snapshot provides a schema example.
