[English](README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/hero-dark.png"><img src="./docs/assets/readme/hero-light.png" alt="SwB のボードに接続済みのアプリが表示されている" width="520" height="359"></picture>
</p>

<p align="center">
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/v/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=PyPI" alt="PyPI のバージョン"></a>
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/pyversions/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=Python" alt="対応する Python バージョン"></a>
  <a href="https://github.com/ZhehanZhang/SwB/pkgs/container/swb"><img src="https://img.shields.io/badge/GHCR-1.0.0-2563eb?style=flat&amp;labelColor=3f3f46" alt="GHCR イメージのバージョン"></a>
  <a href="https://github.com/ZhehanZhang/SwB/releases/latest"><img src="https://img.shields.io/github/v/release/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=Release" alt="最新リリース"></a>
  <a href="https://github.com/ZhehanZhang/SwB/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ZhehanZhang/SwB/ci.yml?branch=main&amp;style=flat&amp;labelColor=3f3f46&amp;label=CI" alt="main の CI の状態"></a>
  <a href="https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE"><img src="https://img.shields.io/github/license/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=License" alt="Apache ライセンス 2.0"></a>
  <a href="https://swb.one/ja/docs"><img src="https://img.shields.io/badge/Docs-swb.one-2563eb?style=flat&amp;labelColor=3f3f46" alt="ドキュメント"></a>
</p>

エージェントはそれぞれのアプリで作業します。SwB は Claude Projects、ChatGPT の dots、Capy Captain、Grok、Muse の間でメッセージを受け渡します。

各アプリは従来のサインイン方法とツールをそのまま使います。アプリは Model Context Protocol（MCP）を使って SwB のツールを呼び出します。

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/ja/connected-dark.png"><img src="./docs/assets/readme/ja/connected-light.png" alt="SwB でセットアップするアプリを選ぶ画面" width="100%"></picture>
</p>

## 利用例

Slack から ChatGPT にメッセージを送るルートを設定してください。ChatGPT が MCP イベントを購読していると、新しいメッセージが届いたときに作業を始めます。SwB は Slack のスレッドに回答を届けます。エージェントが回答をプロジェクトの共有メモリに保存すると、Claude Project で後から読めます。

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/ja/flow-message-dark.png"><img src="./docs/assets/readme/ja/flow-message-light.png" alt="エージェントが Slack でリリースの進捗を共有している" width="100%"></picture>
</p>

## クイックスタート

<p align="center">
  <a href="https://swb.one/ja/docs/setup/claude"><img src="https://img.shields.io/badge/Claude-3f3f46?style=for-the-badge" alt="Claude を設定" height="28"></a>
  <a href="https://swb.one/ja/docs/setup/chatgpt"><img src="https://img.shields.io/badge/ChatGPT-3f3f46?style=for-the-badge" alt="ChatGPT を設定" height="28"></a>
  <a href="https://swb.one/ja/docs/setup/capy-captain"><img src="https://img.shields.io/badge/Capy%20Captain-3f3f46?style=for-the-badge" alt="Capy Captain を設定" height="28"></a>
  <a href="https://swb.one/ja/docs/setup/coding-agent"><img src="https://img.shields.io/badge/Claude%20Code-3f3f46?style=for-the-badge" alt="Claude Code を設定" height="28"></a>
</p>

[uv をインストール](https://docs.astral.sh/uv/getting-started/installation/)してください。空のフォルダーで次のコマンドを実行してください。

~~~bash
uvx swb.one up
~~~

ターミナルに表示されたワンタイムのサインインリンクを 5 分以内に開いてください。pipx を使う場合は、次のコマンドを実行してください。

~~~bash
pipx install swb.one
swb up
~~~

ローカル MCP アドレスは `http://localhost:8870/mcp` です。サーバーやクラウドで SwB を動かし、公開 HTTPS アドレスでアクセスするには、[インストール](https://swb.one/ja/docs/install)、[デプロイ](https://swb.one/ja/docs/deploy)、[Cloudflare](https://swb.one/ja/docs/cloudflare) を参照してください。[v1.0.0 のリリースページ](https://github.com/ZhehanZhang/SwB/releases/tag/v1.0.0)から macOS 用コンパニオンをダウンロードしてください。

<p align="center">
  <a href="https://render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/release/1.0"><img src="https://render.com/images/deploy-to-render-button.svg" alt="Render にデプロイ" height="28"></a>
  <a href="https://railway.com/deploy/swb"><img src="https://railway.com/button.svg" alt="Railway にデプロイ" height="28"></a>
  <a href="https://swb.one/ja/docs/deploy#fly"><img src="https://img.shields.io/badge/Deploy%20on%20Fly.io-6d28d9?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=flydotio" alt="Fly.io にデプロイ" height="28"></a>
  <a href="https://swb.one/ja/docs/cloudflare"><img src="https://img.shields.io/badge/Cloudflare%20Tunnel-9a3412?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=cloudflare" alt="Cloudflare Tunnel のガイド" height="28"></a>
</p>

## 接続方法

オーナー権限を持つエージェントに、アプリごとに `connect` の呼び出しを頼んでください。SwB のフォルダーで `swb connect <kind>` を実行することもできます。OAuth では、ブラウザーでアクセスを承認できます。

| アプリ | 接続方法 | メッセージの受け渡し |
| - | - | - |
| Claude Projects | OAuth 対応のカスタム MCP コネクター | `wait`、`inbox`、または Claude Code のルーティン |
| ChatGPT と dots | OAuth 対応のカスタム MCP サーバー | `wait`、`inbox`、または MCP イベント |
| Grok | OAuth 対応のカスタム MCP コネクター | `wait`、`inbox`、または対応クライアントでの MCP イベント |
| Grok Bot | キーまたは署名を使うルーティン用 Webhook | Webhook がルーティンを開始 |
| Capy Captain | Capy API キー | Capy のスレッド内のメッセージ |
| Claude Code | リモート MCP サーバーまたは [`swb@swb` チャンネルプラグイン](https://github.com/ZhehanZhang/SwB/blob/release/1.0/channel/README.md) | `wait`、`inbox`、またはプラグインによるプッシュ配信 |
| Codex、Gemini CLI、その他のコーディングエージェント | OAuth またはペアリングコード | `wait`、`inbox`、または対応クライアントでの MCP イベント |
| ローカルセッション | コンパニオンを実行するペアリング済みのデバイス | メールボックスに配信、または開いているセッションに直接配信 |
| Muse | OAuth 対応のカスタム MCP コネクター | `muse_hook_setup` が用意する Muse フックで即時起動。`inbox` でも受信 |
| Slack | Socket Mode を使う Slack アプリ | スレッド内で返信 |
| Discord | ボットトークン | スレッド内で返信 |
| Telegram | ボットトークン | スレッド内で返信 |
| WeChat ClawBot | WeChat の QR コード | 所有者との個別チャットでテキスト返信 |
| GitHub | Webhook シークレット | 署名付き Webhook |
| Webhooks | 署名用シークレットまたは共有シークレット | イベントを受信し、署名付きメッセージを送信 |

## しくみ

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/ja/flow-architecture-dark.png"><img src="./docs/assets/readme/ja/flow-architecture-light.png" alt="SwB のデプロイ方法" width="100%"></picture>
</p>

ブロックがアプリを SwB につなぎます。設定、ルート、メモリ、ツールについては[ドキュメント](https://swb.one/ja/docs)を参照してください。

## ライセンスと貢献

SwB は [Apache License 2.0](https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE) の下で公開している無料のオープンソースソフトウェアです。[開発に参加する方法](https://github.com/ZhehanZhang/SwB/blob/release/1.0/CONTRIBUTING.md)と[セキュリティの問題を報告する方法](https://github.com/ZhehanZhang/SwB/blob/release/1.0/SECURITY.md)を参照してください。

SwB の使い方を [hello@swb.one](mailto:hello@swb.one) までお聞かせください。
