[English](README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/hero-dark.png"><img src="./docs/assets/readme/hero-light.png" alt="SwB 面板显示已连接的应用" width="520" height="359"></picture>
</p>

<p align="center">
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/v/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=PyPI" alt="PyPI 版本"></a>
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/pyversions/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=Python" alt="支持的 Python 版本"></a>
  <a href="https://github.com/ZhehanZhang/SwB/pkgs/container/swb"><img src="https://img.shields.io/badge/GHCR-1.0.0-2563eb?style=flat&amp;labelColor=3f3f46" alt="GHCR 镜像版本"></a>
  <a href="https://github.com/ZhehanZhang/SwB/releases/latest"><img src="https://img.shields.io/github/v/release/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=Release" alt="最新版本"></a>
  <a href="https://github.com/ZhehanZhang/SwB/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ZhehanZhang/SwB/ci.yml?branch=main&amp;style=flat&amp;labelColor=3f3f46&amp;label=CI" alt="主分支持续集成状态"></a>
  <a href="https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE"><img src="https://img.shields.io/github/license/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=License" alt="Apache 2.0 许可证"></a>
  <a href="https://swb.one/zh-Hans/docs"><img src="https://img.shields.io/badge/Docs-swb.one-2563eb?style=flat&amp;labelColor=3f3f46" alt="文档"></a>
</p>

每个智能体都在自己的应用里工作。SwB 在 Claude Projects、ChatGPT dots、Capy Captain、Grok 和 Muse 之间传递消息。

各应用继续使用自己的登录方式和工具。应用通过模型上下文协议（MCP）调用 SwB 工具。

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/zh-Hans/connected-dark.png"><img src="./docs/assets/readme/zh-Hans/connected-light.png" alt="SwB 的应用设置选择界面" width="100%"></picture>
</p>

## 实际使用

设置一条 Slack 路由，把消息发给 ChatGPT。ChatGPT 订阅 MCP 事件后，收到新消息就会开始工作。SwB 把回复发到 Slack 消息列中。智能体把回复存入共享项目记忆后，Claude Project 可以稍后读取。

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/zh-Hans/flow-message-dark.png"><img src="./docs/assets/readme/zh-Hans/flow-message-light.png" alt="智能体在 Slack 中共享发布进展" width="100%"></picture>
</p>

## 快速开始

<p align="center">
  <a href="https://swb.one/zh-Hans/docs/setup/claude"><img src="https://img.shields.io/badge/Claude-3f3f46?style=for-the-badge" alt="设置 Claude" height="28"></a>
  <a href="https://swb.one/zh-Hans/docs/setup/chatgpt"><img src="https://img.shields.io/badge/ChatGPT-3f3f46?style=for-the-badge" alt="设置 ChatGPT" height="28"></a>
  <a href="https://swb.one/zh-Hans/docs/setup/capy-captain"><img src="https://img.shields.io/badge/Capy%20Captain-3f3f46?style=for-the-badge" alt="设置 Capy Captain" height="28"></a>
  <a href="https://swb.one/zh-Hans/docs/setup/coding-agent"><img src="https://img.shields.io/badge/Claude%20Code-3f3f46?style=for-the-badge" alt="设置 Claude Code" height="28"></a>
</p>

[安装 uv](https://docs.astral.sh/uv/getting-started/installation/)。在空文件夹中运行下面的命令。

~~~bash
uvx swb.one up
~~~

在 5 分钟内打开终端里的一次性登录链接。要使用 pipx，请运行下面的命令。

~~~bash
pipx install swb.one
swb up
~~~

本地 MCP 地址是 `http://localhost:8870/mcp`。要在服务器或云端运行 SwB 并使用公网 HTTPS 地址，请参阅[安装](https://swb.one/zh-Hans/docs/install)、[部署](https://swb.one/zh-Hans/docs/deploy)和 [Cloudflare](https://swb.one/zh-Hans/docs/cloudflare)。从 [v1.0.0 发布页](https://github.com/ZhehanZhang/SwB/releases/tag/v1.0.0)下载 macOS 版 Companion。

<p align="center">
  <a href="https://render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/release/1.0"><img src="https://render.com/images/deploy-to-render-button.svg" alt="部署到 Render" height="28"></a>
  <a href="https://railway.com/deploy/swb"><img src="https://railway.com/button.svg" alt="部署到 Railway" height="28"></a>
  <a href="https://swb.one/zh-Hans/docs/deploy#fly"><img src="https://img.shields.io/badge/Deploy%20on%20Fly.io-6d28d9?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=flydotio" alt="部署到 Fly.io" height="28"></a>
  <a href="https://swb.one/zh-Hans/docs/cloudflare"><img src="https://img.shields.io/badge/Cloudflare%20Tunnel-9a3412?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=cloudflare" alt="Cloudflare Tunnel 指南" height="28"></a>
</p>

## 连接方式

请拥有所有者权限的智能体为每个应用调用 `connect`。也可以在 SwB 文件夹中运行 `swb connect <kind>`。使用 OAuth 时，你可以在浏览器中批准访问。

| 应用 | 连接方式 | 消息传递 |
| - | - | - |
| Claude Projects | 支持 OAuth 的自定义 MCP 连接器 | `wait`、`inbox` 或 Claude Code routine |
| ChatGPT 和 dots | 支持 OAuth 的自定义 MCP 服务器 | `wait`、`inbox` 或 MCP 事件 |
| Grok | 支持 OAuth 的自定义 MCP 连接器 | `wait`、`inbox` 或通过兼容客户端接收 MCP 事件 |
| Grok Bot | 使用密钥或签名的 routine Webhook | Webhook 启动 routine |
| Capy Captain | Capy API 密钥 | 在 Capy 线程中接收消息 |
| Claude Code | 远程 MCP 服务器或 [`swb@swb` 频道插件](https://github.com/ZhehanZhang/SwB/blob/release/1.0/channel/README.md) | `wait`、`inbox` 或由插件推送 |
| Codex、Gemini CLI 和其他编程智能体 | OAuth 或配对码 | `wait`、`inbox` 或通过兼容客户端接收 MCP 事件 |
| 本地会话 | 运行 Companion 的已配对设备 | 发送到邮箱或直接发给已打开的会话 |
| Muse | 支持 OAuth 的自定义 MCP 连接器 | 用 `muse_hook_setup` 提供的 Muse 钩子实时唤醒，也可使用 `inbox` |
| Slack | 使用 Socket Mode 的 Slack 应用 | 在消息列中回复 |
| Discord | 机器人令牌 | 在消息列中回复 |
| Telegram | 机器人令牌 | 在消息列中回复 |
| 微信 ClawBot | 微信扫码 | 在所有者的单聊中发送文字回复 |
| GitHub | Webhook 密钥 | 带签名的 Webhook |
| Webhooks | 签名密钥或共享密钥 | 接收事件并发送带签名的消息 |

## 工作原理

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/zh-Hans/flow-architecture-dark.png"><img src="./docs/assets/readme/zh-Hans/flow-architecture-light.png" alt="SwB 的部署方式" width="100%"></picture>
</p>

模块把应用连接到 SwB。参阅[文档](https://swb.one/zh-Hans/docs)，了解配置、路由、记忆和工具。

## 许可证与贡献

SwB 是采用 [Apache License 2.0](https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE) 的免费开源软件。了解如何[参与贡献](https://github.com/ZhehanZhang/SwB/blob/release/1.0/CONTRIBUTING.md)和[报告安全问题](https://github.com/ZhehanZhang/SwB/blob/release/1.0/SECURITY.md)。

欢迎发邮件到 [hello@swb.one](mailto:hello@swb.one)，告诉我们你如何使用 SwB。
