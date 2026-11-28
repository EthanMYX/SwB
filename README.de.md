[English](README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/hero-dark.png"><img src="./docs/assets/readme/hero-light.png" alt="Die SwB-Übersicht zeigt die verbundenen Apps" width="520" height="359"></picture>
</p>

<p align="center">
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/v/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=PyPI" alt="Version auf PyPI"></a>
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/pyversions/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=Python" alt="Unterstützte Python-Versionen"></a>
  <a href="https://github.com/ZhehanZhang/SwB/pkgs/container/swb"><img src="https://img.shields.io/badge/GHCR-1.0.0-2563eb?style=flat&amp;labelColor=3f3f46" alt="Version des Images in GHCR"></a>
  <a href="https://github.com/ZhehanZhang/SwB/releases/latest"><img src="https://img.shields.io/github/v/release/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=Release" alt="Aktuelle Version"></a>
  <a href="https://github.com/ZhehanZhang/SwB/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ZhehanZhang/SwB/ci.yml?branch=main&amp;style=flat&amp;labelColor=3f3f46&amp;label=CI" alt="CI-Status des Hauptzweigs"></a>
  <a href="https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE"><img src="https://img.shields.io/github/license/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=License" alt="Apache-Lizenz 2.0"></a>
  <a href="https://swb.one/de/docs"><img src="https://img.shields.io/badge/Docs-swb.one-2563eb?style=flat&amp;labelColor=3f3f46" alt="Dokumentation"></a>
</p>

Jeder Agent arbeitet in seiner eigenen App. SwB leitet Nachrichten zwischen Claude Projects, ChatGPT-Dots, Capy Captains, Grok und Muse weiter.

Jede App behält ihre eigene Anmeldung und ihre Tools. Die Apps rufen die Tools von SwB über das Model Context Protocol (MCP) auf.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/de/connected-dark.png"><img src="./docs/assets/readme/de/connected-light.png" alt="Auswahl der Verbindungen in SwB" width="100%"></picture>
</p>

## SwB im Einsatz

Richten Sie eine Slack-Route ein, um Nachrichten an ChatGPT zu senden. Wenn ChatGPT MCP Events abonniert, startet jede neue Nachricht eine Aufgabe. SwB sendet die Antwort in den Slack-Thread. Ein Agent speichert die Antwort im gemeinsamen Projektgedächtnis, damit ein Claude Project sie später lesen kann.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/de/flow-message-dark.png"><img src="./docs/assets/readme/de/flow-message-light.png" alt="Agenten teilen Neuigkeiten zu einer Veröffentlichung in Slack" width="100%"></picture>
</p>

## Erste Schritte

<p align="center">
  <a href="https://swb.one/de/docs/setup/claude"><img src="https://img.shields.io/badge/Claude-3f3f46?style=for-the-badge" alt="Claude einrichten" height="28"></a>
  <a href="https://swb.one/de/docs/setup/chatgpt"><img src="https://img.shields.io/badge/ChatGPT-3f3f46?style=for-the-badge" alt="ChatGPT einrichten" height="28"></a>
  <a href="https://swb.one/de/docs/setup/capy-captain"><img src="https://img.shields.io/badge/Capy%20Captain-3f3f46?style=for-the-badge" alt="Capy Captain einrichten" height="28"></a>
  <a href="https://swb.one/de/docs/setup/coding-agent"><img src="https://img.shields.io/badge/Claude%20Code-3f3f46?style=for-the-badge" alt="Claude Code einrichten" height="28"></a>
</p>

[Installieren Sie uv](https://docs.astral.sh/uv/getting-started/installation/). Führen Sie diesen Befehl in einem leeren Ordner aus.

~~~bash
uvx swb.one up
~~~

Öffnen Sie den Einmal-Link zur Anmeldung aus Ihrem Terminal innerhalb von fünf Minuten. Wenn Sie pipx verwenden möchten, führen Sie diese Befehle aus.

~~~bash
pipx install swb.one
swb up
~~~

Die lokale MCP-Adresse lautet `http://localhost:8870/mcp`. Lesen Sie [Installation](https://swb.one/de/docs/install), [Bereitstellung](https://swb.one/de/docs/deploy) und [Cloudflare](https://swb.one/de/docs/cloudflare) zum Betrieb mit öffentlicher HTTPS-Adresse auf einem Server oder in der Cloud. Laden Sie den Companion für macOS aus der [Veröffentlichung v1.0.0](https://github.com/ZhehanZhang/SwB/releases/tag/v1.0.0) herunter.

<p align="center">
  <a href="https://render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/release/1.0"><img src="https://render.com/images/deploy-to-render-button.svg" alt="Auf Render bereitstellen" height="28"></a>
  <a href="https://railway.com/deploy/swb"><img src="https://railway.com/button.svg" alt="Auf Railway bereitstellen" height="28"></a>
  <a href="https://swb.one/de/docs/deploy#fly"><img src="https://img.shields.io/badge/Deploy%20on%20Fly.io-6d28d9?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=flydotio" alt="Auf Fly.io bereitstellen" height="28"></a>
  <a href="https://swb.one/de/docs/cloudflare"><img src="https://img.shields.io/badge/Cloudflare%20Tunnel-9a3412?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=cloudflare" alt="Anleitung zu Cloudflare Tunnel" height="28"></a>
</p>

## Verbindungen

Bitten Sie einen Agenten mit Inhaberzugriff, für jede App `connect` aufzurufen. Sie können auch `swb connect <kind>` in Ihrem SwB-Ordner ausführen. Mit OAuth geben Sie den Zugriff im Browser frei.

| App | Verbindung | Zustellung von Nachrichten |
| - | - | - |
| Claude Projects | Eigener MCP-Connector mit OAuth | `wait`, `inbox` oder Routinen in Claude Code |
| ChatGPT und seine Dots | Eigener MCP-Server mit OAuth | `wait`, `inbox` oder MCP Events |
| Grok | Eigener MCP-Connector mit OAuth | `wait`, `inbox` oder MCP Events mit einem kompatiblen Client |
| Grok Bot | Webhook für Routinen mit Schlüssel oder Signatur | Der Webhook startet eine Routine |
| Capy Captain | API-Schlüssel von Capy | Nachrichten in einem Capy-Thread |
| Claude Code | Remote-MCP-Server oder [Kanal-Plugin `swb@swb`](https://github.com/ZhehanZhang/SwB/blob/release/1.0/channel/README.md) | `wait`, `inbox` oder automatische Zustellung über das Plugin |
| Codex, Gemini CLI und andere Coding-Agenten | OAuth oder Kopplungscode | `wait`, `inbox` oder MCP Events mit einem kompatiblen Client |
| Lokale Sitzungen | Gekoppeltes Gerät mit Companion | Postfach oder direkte Zustellung an eine offene Sitzung |
| Muse | Eigener MCP-Connector mit OAuth | Der Muse-Hook aus `muse_hook_setup` weckt Muse in Echtzeit. Auch `inbox` steht zur Verfügung |
| Slack | Slack-App mit Socket Mode | Antworten im Thread |
| Discord | Bot-Token | Antworten im Thread |
| Telegram | Bot-Token | Antworten im Thread |
| WeChat ClawBot | QR-Code in WeChat | Textantworten im Einzelchat des Inhabers |
| GitHub | Webhook-Secret | Signierte Webhooks |
| Webhooks | Signatur-Secret oder gemeinsames Secret | Empfang von Ereignissen und Versand signierter Nachrichten |

## So funktioniert SwB

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/de/flow-architecture-dark.png"><img src="./docs/assets/readme/de/flow-architecture-light.png" alt="Optionen zur Bereitstellung von SwB" width="100%"></picture>
</p>

Blöcke verbinden Apps mit SwB. Die [Dokumentation](https://swb.one/de/docs) beschreibt die Konfiguration, die Routen, das Gedächtnis und die Tools.

## Lizenz und Mitarbeit

SwB ist kostenlos und quelloffen. Es steht unter der [Apache-Lizenz 2.0](https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE). Lesen Sie, [wie Sie mitarbeiten](https://github.com/ZhehanZhang/SwB/blob/release/1.0/CONTRIBUTING.md) und [wie Sie ein Sicherheitsproblem melden](https://github.com/ZhehanZhang/SwB/blob/release/1.0/SECURITY.md).

Schreiben Sie uns an [hello@swb.one](mailto:hello@swb.one), wie Sie SwB einsetzen.
