# Contributing to Yingjie Creator

[简体中文](#简体中文)

## Scope

Yingjie Creator is a starter framework for further development and enterprise integration. Keep contributions focused on reusable framework behavior. Describe which workflow or integration point changes, and update the README or integration guide when behavior or setup changes.

Before opening a pull request, confirm that you have the right to contribute the code and any media, fonts, or data included with it. Review [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md). A pull request does not grant commercial-use permission.

## Development checks

Use Python 3.12 or 3.13, Node.js 24, and FFmpeg for media tests.

```sh
python -m pip install -r requirements-dev.txt
npm --prefix creator ci
python -m pytest -q
npm --prefix creator test
npm --prefix creator run build
```

Do not commit API keys, `.env` files, `creator_srai.json`, customer data, or generated production assets. Use synthetic fixtures and redact credentials from logs.

## Pull requests

Include the problem, the user-visible effect, the checks you ran, and any provider or platform assumptions. Keep unrelated changes out of the request.

## 简体中文

映界 Creator 是供二次开发和企业集成使用的基础框架。提交内容应聚焦可复用的框架能力，说明影响的工作流或接入点。若行为或运行方式发生变化，请同步更新 README 或接口说明。

提交前请确认你有权提交相关代码、媒体、字体和数据，并阅读 [LICENSE](LICENSE) 与 [第三方声明](THIRD_PARTY_NOTICES.md)。提交拉取请求不构成商业使用授权。

使用 Python 3.12 或 3.13、Node.js 24 和 FFmpeg 运行以下检查：

```sh
python -m pip install -r requirements-dev.txt
npm --prefix creator ci
python -m pytest -q
npm --prefix creator test
npm --prefix creator run build
```

不要提交 API 密钥、`.env`、`creator_srai.json`、客户数据或生产生成素材。测试使用合成数据，日志中应删除凭证。

拉取请求请说明问题、用户可见影响、运行过的检查，以及依赖的模型服务或平台假设。请将无关改动留在其他提交中。
