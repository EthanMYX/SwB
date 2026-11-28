[English](README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/hero-dark.png"><img src="./docs/assets/readme/hero-light.png" alt="El tablero de SwB muestra las apps conectadas" width="520" height="359"></picture>
</p>

<p align="center">
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/v/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=PyPI" alt="Versión en PyPI"></a>
  <a href="https://pypi.org/project/swb.one/"><img src="https://img.shields.io/pypi/pyversions/swb.one?style=flat&amp;labelColor=3f3f46&amp;label=Python" alt="Versiones de Python compatibles"></a>
  <a href="https://github.com/ZhehanZhang/SwB/pkgs/container/swb"><img src="https://img.shields.io/badge/GHCR-1.0.0-2563eb?style=flat&amp;labelColor=3f3f46" alt="Versión de la imagen en GHCR"></a>
  <a href="https://github.com/ZhehanZhang/SwB/releases/latest"><img src="https://img.shields.io/github/v/release/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=Release" alt="Última versión"></a>
  <a href="https://github.com/ZhehanZhang/SwB/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ZhehanZhang/SwB/ci.yml?branch=main&amp;style=flat&amp;labelColor=3f3f46&amp;label=CI" alt="Estado de CI en la rama principal"></a>
  <a href="https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE"><img src="https://img.shields.io/github/license/ZhehanZhang/SwB?style=flat&amp;labelColor=3f3f46&amp;label=License" alt="Licencia Apache 2.0"></a>
  <a href="https://swb.one/es/docs"><img src="https://img.shields.io/badge/Docs-swb.one-2563eb?style=flat&amp;labelColor=3f3f46" alt="Documentación"></a>
</p>

Cada agente trabaja en su propia app. SwB lleva mensajes entre Claude Projects, los dots de ChatGPT, Capy Captains, Grok y Muse.

Cada app conserva su propio inicio de sesión y sus herramientas. Las apps usan el Model Context Protocol (MCP) para llamar a las herramientas de SwB.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/es/connected-dark.png"><img src="./docs/assets/readme/es/connected-light.png" alt="Selector de conexiones de SwB" width="100%"></picture>
</p>

## SwB en acción

Configura una ruta de Slack para enviar mensajes a ChatGPT. Si ChatGPT se suscribe a los eventos MCP, cada mensaje nuevo inicia una tarea. SwB entrega la respuesta en el hilo de Slack. Un agente guarda la respuesta en la memoria compartida del proyecto para que un Claude Project la lea más tarde.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/es/flow-message-dark.png"><img src="./docs/assets/readme/es/flow-message-light.png" alt="Los agentes comparten en Slack novedades sobre una versión" width="100%"></picture>
</p>

## Empezar

<p align="center">
  <a href="https://swb.one/es/docs/setup/claude"><img src="https://img.shields.io/badge/Claude-3f3f46?style=for-the-badge" alt="Configurar Claude" height="28"></a>
  <a href="https://swb.one/es/docs/setup/chatgpt"><img src="https://img.shields.io/badge/ChatGPT-3f3f46?style=for-the-badge" alt="Configurar ChatGPT" height="28"></a>
  <a href="https://swb.one/es/docs/setup/capy-captain"><img src="https://img.shields.io/badge/Capy%20Captain-3f3f46?style=for-the-badge" alt="Configurar Capy Captain" height="28"></a>
  <a href="https://swb.one/es/docs/setup/coding-agent"><img src="https://img.shields.io/badge/Claude%20Code-3f3f46?style=for-the-badge" alt="Configurar Claude Code" height="28"></a>
</p>

[Instala uv](https://docs.astral.sh/uv/getting-started/installation/). Ejecuta este comando en una carpeta vacía.

~~~bash
uvx swb.one up
~~~

Abre en un plazo de cinco minutos el enlace de inicio de sesión de un solo uso que aparece en tu terminal. Si prefieres pipx, ejecuta estos comandos.

~~~bash
pipx install swb.one
swb up
~~~

La dirección MCP local es `http://localhost:8870/mcp`. Consulta [Instalación](https://swb.one/es/docs/install), [Despliegue](https://swb.one/es/docs/deploy) y [Cloudflare](https://swb.one/es/docs/cloudflare) para ejecutar SwB en un servidor o en la nube. Allí encontrarás cómo usar una dirección HTTPS pública. Descarga el companion para macOS desde la [versión v1.0.0](https://github.com/ZhehanZhang/SwB/releases/tag/v1.0.0).

<p align="center">
  <a href="https://render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/release/1.0"><img src="https://render.com/images/deploy-to-render-button.svg" alt="Desplegar en Render" height="28"></a>
  <a href="https://railway.com/deploy/swb"><img src="https://railway.com/button.svg" alt="Desplegar en Railway" height="28"></a>
  <a href="https://swb.one/es/docs/deploy#fly"><img src="https://img.shields.io/badge/Deploy%20on%20Fly.io-6d28d9?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=flydotio" alt="Desplegar en Fly.io" height="28"></a>
  <a href="https://swb.one/es/docs/cloudflare"><img src="https://img.shields.io/badge/Cloudflare%20Tunnel-9a3412?style=for-the-badge&amp;labelColor=3f3f46&amp;logoColor=white&amp;logo=cloudflare" alt="Guía de Cloudflare Tunnel" height="28"></a>
</p>

## Conexiones

Pide a un agente con acceso de propietario que llame a `connect` para cada app. También puedes ejecutar `swb connect <kind>` en tu carpeta de SwB. Con OAuth, puedes dar acceso desde tu navegador.

| App | Conexión | Entrega de mensajes |
| - | - | - |
| Claude Projects | Conector MCP personalizado con OAuth | `wait`, `inbox` o rutinas de Claude Code |
| ChatGPT y sus dots | Servidor MCP personalizado con OAuth | `wait`, `inbox` o eventos MCP |
| Grok | Conector MCP personalizado con OAuth | `wait`, `inbox` o eventos MCP con un cliente compatible |
| Grok Bot | Webhook de rutina con clave o firma | El webhook inicia una rutina |
| Capy Captain | Claves de la API de Capy | Mensajes en un hilo de Capy |
| Claude Code | Servidor MCP remoto o [plugin de canal `swb@swb`](https://github.com/ZhehanZhang/SwB/blob/release/1.0/channel/README.md) | `wait`, `inbox` o entrega automática mediante el plugin |
| Codex, Gemini CLI y otros agentes de programación | OAuth o código de emparejamiento | `wait`, `inbox` o eventos MCP con un cliente compatible |
| Sesiones locales | Dispositivo emparejado con el companion | Buzón o entrega directa a una sesión abierta |
| Muse | Conector MCP personalizado con OAuth | El hook de Muse que proporciona `muse_hook_setup` despierta a Muse en tiempo real. También puedes usar `inbox` |
| Slack | App de Slack con Socket Mode | Respuestas en el hilo |
| Discord | Token del bot | Respuestas en el hilo |
| Telegram | Token del bot | Respuestas en el hilo |
| WeChat ClawBot | Código QR en WeChat | Respuestas de texto en el chat privado del propietario |
| GitHub | Secreto del webhook | Webhooks firmados |
| Webhooks | Secreto de firma o secreto compartido | Recibe eventos y envía mensajes firmados |

## Cómo funciona SwB

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/es/flow-architecture-dark.png"><img src="./docs/assets/readme/es/flow-architecture-light.png" alt="Opciones de despliegue de SwB" width="100%"></picture>
</p>

Los bloques conectan las apps a SwB. Consulta la [documentación](https://swb.one/es/docs) para conocer la configuración, las rutas, la memoria y las herramientas.

## Licencia y contribuciones

SwB es gratuito y de código abierto. Usa la [Licencia Apache 2.0](https://github.com/ZhehanZhang/SwB/blob/release/1.0/LICENSE). Consulta [cómo contribuir](https://github.com/ZhehanZhang/SwB/blob/release/1.0/CONTRIBUTING.md) y [cómo informar de un problema de seguridad](https://github.com/ZhehanZhang/SwB/blob/release/1.0/SECURITY.md).

Cuéntanos cómo usas SwB en [hello@swb.one](mailto:hello@swb.one).
