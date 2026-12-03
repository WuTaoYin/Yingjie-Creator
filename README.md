# 映界 Creator

### 面向企业 AIGC 智能体的创作工作台基础框架

[English](README.en.md)

映界 Creator 是面向企业 AIGC 智能体的创作工作台基础框架，适用于企业 AIGC 创作、AI 图片生成、图像编辑、产品视觉设计、剧本与 AI 分镜、逐镜视频创作和生成式媒体工作流。它可承载品牌视觉、文创产品、展陈和短视频等创作流程。设计人员可整理企业简报、参考图和提示词，比较候选方案，也可将故事拆成逐镜可编辑的制作任务。开发者可接入企业内部模型和项目系统。

**项目定位：**本项目仅提供 AIGC 创作工作台的基础框架，供开发者和企业团队开展二次开发与系统集成。它不是开箱即用的完整企业产品。投入生产前，需按具体业务对模型、权限、数据隔离、任务调度、部署和运维进行适配与验证。

项目公开源码供非商业使用。商业使用须取得作者书面许可。 [项目许可](LICENSE) · [作者 WuTaoYin](https://github.com/WuTaoYin)

## 创作工作流

| 工作区 | 可以完成的操作 | 运行依赖 |
| --- | --- | --- |
| 图片与产品设计 | 文生图或参考图生成，比较候选，选定方案，生成彩色三视图和黑白线稿 | 配置图片生成通道 |
| 图片编辑 | 裁剪、旋转、翻转、色彩调整和手绘蒙版。可提交修图、局部重绘和扩图 | 本机像素编辑无需模型，生成式编辑需要兼容 Images Edits 的服务 |
| 剧本与分镜 | 生成剧本，转换为可编辑分镜，调整画面、时长、运镜和参考图 | 新剧本用文本通道，已有剧本转分镜由本机处理 |
| 逐镜视频与交付 | 为每镜选择或生成首帧，单独提交视频任务，预览与下载片段，裁剪、转场、混音和合成 MP4 | 首帧用图片通道，视频生成用视频通道，合成用 FFmpeg 和 FFprobe |
| 无限画布和素材 | 导入图片和视频，组织文本、图片、视频节点与连线，从视频中截取首帧或尾帧，导出工作区 JSON | 本机组织和编辑无需模型，生成节点使用配置的通道 |
| 企业设计简报 | 在接口设置导入 JSON，或由企业系统登记简报。核对后将设计方向应用到图片工作区 | 可独立导入，也可调用映界自己的 API |

图片创作可用自然语言整理需求和拟定提示词。接入支持视觉输入的文本模型后，还可根据参考图反推提示词、融合创作要求并推荐共用场景。只想了解流程时，可手动打开随包的合成案例。正式生成使用当前项目的输入和已配置的服务。

## 能力边界

- **创作 Agent** 使用本地规则模板整理可编辑分镜，支持分镜导出和待接入任务。短剧、动效和文创工作室提供需求编排与任务草稿。要实现自主决策和专用生成服务，由二次开发者接入自己的编排器和模型。
- **分割和自动抠图** 需要独立模型适配。当前图片工作区可手绘蒙版，也可将蒙版发送给支持局部编辑的服务。
- **即梦** 支持载入按约定准备的本地画布快照。使用即梦作为生成通道时，需单独安装官方 CLI 并在运行主机登录。

## 安装与运行

使用 Python 3.12 或 3.13、Node.js 24 LTS 和 npm。运行视频合成或媒体回归时，将 FFmpeg 和 FFprobe 加入系统 PATH。无需密钥即可查看本地工作区和合成样例。

在仓库根目录执行以下命令。macOS 和 Linux 使用 `.venv/bin/python` 替代 PowerShell 示例中的虚拟环境解释器。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm --prefix creator ci
npm --prefix creator run build
.\.venv\Scripts\python.exe start.py
```

打开工作台，在 **接口设置** 选择需要的图片、图片编辑、视频或文本通道，填写服务地址、密钥和模型 ID。密钥由服务端保存，浏览器仅接收配置状态。由进程注入的环境变量优先于页面设置。 [本地工作台](http://127.0.0.1:5198/) · [环境变量模板](.env.example)

工作区保存在浏览器 IndexedDB，可通过 **接口设置 → 导出项目 JSON** 备份。供应商密钥保存在数据目录下的 `creator_srai.json`，生成文件、任务回执和导入的企业简报也保存在该目录。Windows 默认使用 `%LOCALAPPDATA%\YingjieCreatorOSS`，macOS 和 Linux 默认使用 `${XDG_DATA_HOME:-$HOME/.local/share}/yingjie-creator`。设置 `CREATOR_DATA_DIR` 可指定其他位置。

## 企业接入与二次开发

- 已实现 Chat Completions 文本生成与视觉分析、Images 生图与蒙版编辑，以及异步视频提交、查询和媒体读取。背景移除、自动分割和短剧、动效、文创工作室的专用生成服务尚需适配。 [接口协议](docs/integrations.md#生成与任务生命周期)
- 从企业项目系统登记简报、提交生成任务、读取任务状态和媒体。默认服务监听本机地址，跨主机集成使用服务端 Bearer 令牌。共享部署需要配置企业网关、权限隔离和工作队列。 [企业接入说明](docs/integrations.md) · [本地 OpenAPI](http://127.0.0.1:5198/docs)
- React 界面、工作流和客户端契约在 `creator/src`。FastAPI 路由、供应商适配和媒体任务在 `src/mvp/services`。开发时先运行 `start.py`，再用 `npm --prefix creator run dev` 热更新。可通过 `CREATOR_API_TARGET` 指定开发后端。

```sh
python -m pip install -r requirements-dev.txt
python -m pytest -q
npm --prefix creator test
npm --prefix creator run build
```

第三方 npm 依赖和字体沿用各自的许可证，可在依赖清单和 [第三方声明](THIRD_PARTY_NOTICES.md) 中查看。仓库样例使用合成素材。 [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [行为准则](CODE_OF_CONDUCT.md)
