import asyncio
import base64
import json
import os
from pathlib import Path
import secrets
import socket
from tempfile import TemporaryDirectory

import httpx
import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from switchboard.app import create_app
from switchboard.core import Switchboard


PACKAGE = Path(__file__).resolve().parents[3]
CALLBACK_PATH = "/__sdk_test/callback"
CALLBACK_HOST = "swift-sdk.example.test"
CALLBACK_IP = "8.8.8.8"
CALLBACK_URL = httpx.URL(f"https://{CALLBACK_HOST}{CALLBACK_PATH}")
SENDER = "swift-sender"
RECIPIENT = "swift-recipient"


async def resolve_callback(host, port):
    if (host, port) == (CALLBACK_HOST, 443):
        return [CALLBACK_IP]
    return []


class LoopbackCallbackTransport(httpx.AsyncBaseTransport):
    def __init__(self, server_url):
        self.destination = httpx.URL(server_url + CALLBACK_PATH)
        self.transport = httpx.AsyncHTTPTransport(trust_env=False)

    async def handle_async_request(self, request):
        if (request.method != "POST" or request.url != CALLBACK_URL.copy_with(host=CALLBACK_IP)
                or request.headers.get("host") != CALLBACK_HOST
                or request.extensions.get("sni_hostname") != CALLBACK_HOST):
            raise httpx.ConnectError("Unexpected callback target")
        return await self.transport.handle_async_request(httpx.Request(
            "POST", self.destination, headers=request.headers, content=await request.aread(),
        ))

    async def aclose(self):
        await self.transport.aclose()


def app_with_receiver(core, directory):
    async def capture(request):
        body = await request.body()
        payload = json.loads(body)
        if payload.get("type") == "verification":
            filename = "challenge.json"
            reply = JSONResponse({"challenge": payload["challenge"]})
        elif payload.get("name") == "switchboard.message.created":
            filename = "event.json"
            reply = Response(status_code=204)
        else:
            return Response(status_code=400)
        record = {
            "headers": dict(request.headers),
            "body": base64.b64encode(body).decode("ascii"),
        }
        pending = directory / f"{filename}.tmp"
        pending.write_text(json.dumps(record), encoding="utf-8")
        pending.replace(directory / filename)
        return reply

    receiver = Starlette(routes=[Route(CALLBACK_PATH, capture, methods=["POST"])])
    production_app = create_app(core)

    async def app(scope, receive, send):
        if scope["type"] == "http" and scope["path"] == CALLBACK_PATH:
            await receiver(scope, receive, send)
        else:
            await production_app(scope, receive, send)

    return app


async def test(directory, listener):
    server_url = f"http://127.0.0.1:{listener.getsockname()[1]}"
    config = directory / "switchboard.yaml"
    config.write_text(json.dumps({
        "version": 2,
        "blocks": {"mcp": {"wait": {"max_s": 1}}},
        "public_url": server_url,
        "data_dir": str(directory / "state"),
    }), encoding="utf-8")
    core = Switchboard(config_path=config, env={})
    events = core.blocks["mcp"].events
    events.resolver = resolve_callback
    events.transport = LoopbackCallbackTransport(server_url)
    fixture = directory / "fixture.json"
    fixture.write_text(json.dumps({
        "serverURL": server_url,
        "senderCode": core.connections.mint(agent=SENDER, project=None, client="swift-sdk", by="owner")["code"],
        "recipientCode": core.connections.mint(agent=RECIPIENT, project=None, client="swift-sdk", by="owner")["code"],
        "recipient": RECIPIENT,
        "callbackURL": str(CALLBACK_URL),
        "secret": "whsec_" + base64.b64encode(secrets.token_bytes(32)).decode("ascii"),
    }), encoding="utf-8")
    server = uvicorn.Server(uvicorn.Config(
        app_with_receiver(core, directory), lifespan="on", proxy_headers=False, access_log=False,
        log_level="warning", timeout_graceful_shutdown=3,
    ))
    serving = asyncio.create_task(server.serve(sockets=[listener]))
    process = None
    try:
        async with asyncio.timeout(10):
            while not server.started:
                if serving.done():
                    await serving
                    raise RuntimeError("SwB exited before startup")
                await asyncio.sleep(0.02)
        process = await asyncio.create_subprocess_exec(
            "swift", "test", "--package-path", str(PACKAGE), "--filter", "LiveTests",
            env={**os.environ, "SWB_LIVE_FIXTURE": str(fixture)},
        )
        async with asyncio.timeout(300):
            return await process.wait()
    finally:
        if process is not None and process.returncode is None:
            process.kill()
            await process.wait()
        server.should_exit = True
        await serving


def main():
    with TemporaryDirectory(prefix="swb-swift-") as path, socket.create_server(("127.0.0.1", 0)) as listener:
        return asyncio.run(test(Path(path), listener))


if __name__ == "__main__":
    raise SystemExit(main())
