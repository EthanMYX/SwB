from __future__ import annotations

import asyncio
import base64
import hmac
import json
import logging
import socket
import time
from contextlib import asynccontextmanager, suppress

import httpx
import pytest
import uvicorn
from aiohttp import web

from conftest import STATIC_KEY, acall, base_config, eventually, new_core, payload
from switchboard.app import create_app
from switchboard.auth import Principal
from switchboard.companion import client
from switchboard.companion.caps import registry, webhook
from switchboard.companion.caps._webhook_manifest import manifest, webhooks
from switchboard.companion.caps.base import CapabilityError, JobContext
from switchboard.companion.caps.webhook import WebhookCapability

ENV = "SWB_WEBHOOK_ASSISTANT"
KEY = b"fixture-only signing key"
WEBHOOK = {"name": "assistant", "url": "http://127.0.0.1:8644/webhooks/swb",
           "auth": "standard-webhooks", "secret_env": ENV}
MESSAGE = {"agent": "assistant", "conversation": "h_1234", "handle": "h_1234", "message_id": "msg_1",
           "from": {"agent": "sender"}, "subject": "Review", "text": "SwB framed content 火\n"}


def encode(**fields):
    return json.dumps({**WEBHOOK, **fields}).encode()


def write_manifest(tmp_path, monkeypatch, **fields):
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
    path = tmp_path / "swb" / "webhook"
    path.mkdir(parents=True, exist_ok=True)
    file = path / "assistant.json"
    file.write_bytes(encode(**fields))
    return file


def verify(headers, body, key):
    webhook_id = headers["webhook-id"]
    timestamp = headers["webhook-timestamp"]
    assert abs(time.time() - int(timestamp)) < 300
    signed_content = b".".join((webhook_id.encode(), timestamp.encode(), body))
    expected = base64.b64encode(hmac.new(key, signed_content, "sha256").digest()).decode()
    assert any(hmac.compare_digest(entry, f"v1,{expected}") for entry in headers["webhook-signature"].split())
    return webhook_id


@asynccontextmanager
async def receiver(handler):
    app = web.Application()
    app.router.add_post("/{path:.*}", handler)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        await web.SockSite(runner, listener).start()
        try:
            yield f"http://127.0.0.1:{listener.getsockname()[1]}"
        finally:
            await runner.cleanup()


@pytest.fixture
def job():
    async def unexpected(*args):
        pytest.fail("The webhook must only post to its receiver")

    return JobContext("test-job", unexpected, unexpected)


@pytest.mark.parametrize(("fields", "reason"), [
    ({"extra": "x"}, "four webhook manifest fields"),
    ({"name": "Assistant"}, "valid SwB agent"),
    ({"name": "owner"}, "valid SwB agent"),
    ({"name": "local"}, "valid SwB agent"),
    ({"auth": None}, "bearer authentication"),
    ({"secret_env": "HOME"}, "SWB_WEBHOOK_ prefix"),
    ({"secret_env": "SWB_WEBHOOK_"}, "SWB_WEBHOOK_ prefix"),
    ({"url": "https://user:pass@127.0.0.1/"}, "HTTP or HTTPS"),
    ({"url": "http://127.0.0.1/#fragment"}, "HTTP or HTTPS"),
    ({"url": "http://127.0.0.1:0/"}, "HTTP or HTTPS"),
    ({"url": "http://127.1/"}, "HTTP or HTTPS"),
    ({"url": "http://127.0.0.1:65536/"}, "HTTP or HTTPS"),
    ({"url": "file:///tmp/file"}, "HTTP or HTTPS"),
])
def test_manifest_rejects_invalid_fields(fields, reason):
    with pytest.raises(ValueError, match=reason):
        manifest(encode(**fields))


def test_manifest_loading_reports_bad_files_and_keeps_valid_ones(tmp_path, monkeypatch, caplog):
    file = write_manifest(tmp_path, monkeypatch)
    file.with_name("bad.json").write_bytes(b"{broken")
    file.with_name("duplicate.json").write_bytes(encode())
    file.with_name("oversized.json").write_bytes(encode() + b" " * 32768)
    file.with_name("repeated-field.json").write_bytes(encode()[:-1] + b', "name": "spare"}')
    got, errors = webhooks()
    assert list(got) == ["assistant"]
    assert got["assistant"].secret_env == ENV
    assert errors == {
        "bad.json": "Check the JSON in this webhook manifest.",
        "duplicate.json": "Use each webhook agent name once.",
        "oversized.json": "Use a webhook manifest up to 32 KiB.",
        "repeated-field.json": "Use each webhook manifest field once.",
    }
    caps, unavailable = registry(("webhook",), tmp_path)
    assert isinstance(caps["webhook"], WebhookCapability) and unavailable == {}
    assert "Webhook manifest bad.json." in caplog.text


@pytest.mark.parametrize("host", [
    "8.8.8.8", "[2001:4860:4860::8888]", "169.254.169.254", "[fe80::1]", "0.0.0.0",
    "100.63.255.255", "100.128.0.0", "[::ffff:8.8.8.8]", "[::ffff:169.254.169.254]", "192.0.2.1", "239.0.0.1",
])
def test_manifest_rejects_nonprivate_addresses(host):
    with pytest.raises(ValueError, match="loopback, private or shared"):
        manifest(encode(url=f"http://{host}/"))


@pytest.mark.parametrize("host", [
    "127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.0.1", "[::1]", "[fd00::1]",
    "100.64.0.0", "100.127.255.255", "[::ffff:100.64.0.1]",
])
def test_manifest_accepts_loopback_and_private_addresses(host):
    assert manifest(encode(url=f"http://{host}/")).name == "assistant"


def test_manifest_checks_every_dns_address(monkeypatch):
    original = socket.getaddrinfo

    def getaddrinfo(host, port, **kwargs):
        assert host == "receiver.test"
        return original("127.0.0.1", port, **kwargs) + original("8.8.8.8", port, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    with pytest.raises(ValueError, match="loopback, private or shared"):
        manifest(encode(url="http://receiver.test/"))


@pytest.mark.parametrize("wrapped", [False, True])
async def test_signs_exact_body_and_pins_checked_dns(wrapped, tmp_path, monkeypatch, job):
    original = socket.getaddrinfo
    lookups, received = [], []

    def getaddrinfo(host, port, *args, **kwargs):
        if host == "receiver.test":
            lookups.append(host)
            assert len(lookups) <= 2, "The connection must use the checked DNS addresses"
            host = "127.0.0.1"
        return original(host, port, *args, **kwargs)

    async def handle(request):
        body = await request.read()
        assert verify(request.headers, body, KEY) == MESSAGE["message_id"]
        received.append((request.host, request.content_type, json.loads(body)))
        return web.Response(status=202)

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    async with receiver(handle) as local:
        url = local.replace("127.0.0.1", "receiver.test")
        write_manifest(tmp_path, monkeypatch, url=url + "/webhooks/swb")
        monkeypatch.setenv(ENV, "whsec_" + base64.b64encode(KEY).decode() if wrapped else KEY.decode())
        cap = WebhookCapability()
        assert cap.available() is None
        assert await cap.invoke("wake", MESSAGE, job) == {}
    assert len(lookups) == 2
    assert received == [(url.removeprefix("http://"), "application/json", {
        "type": "swb.message", **MESSAGE, "reply": 'Call the SwB reply tool with conversation="h_1234" and your answer.',
    })]


async def test_send_rechecks_dns_and_keeps_the_secret_private(tmp_path, monkeypatch, caplog, job):
    original = socket.getaddrinfo
    lookups = []

    def getaddrinfo(host, port, *args, **kwargs):
        if host == "receiver.test":
            lookups.append(host)
            host = "127.0.0.1" if len(lookups) == 1 else "8.8.8.8"
        return original(host, port, *args, **kwargs)

    def unexpected(*args, **kwargs):
        pytest.fail("A changed DNS address must prevent the connection")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    monkeypatch.setattr(webhook, "ClientSession", unexpected)
    monkeypatch.setenv(ENV, KEY.decode())
    caplog.set_level(logging.DEBUG)
    write_manifest(tmp_path, monkeypatch, url="http://receiver.test/webhooks/swb")
    cap = WebhookCapability()
    assert cap.available() is None
    with pytest.raises(CapabilityError, match="Check the local webhook") as failure:
        await cap.invoke("wake", MESSAGE, job)
    assert len(lookups) == 2
    assert KEY.decode() not in str(failure.value) + caplog.text


async def test_bearer_and_redirect_refusal(tmp_path, monkeypatch, caplog, job):
    secret = "fixture-only-bearer"
    seen = []

    async def handle(request):
        seen.append(request.path)
        assert hmac.compare_digest(request.headers["Authorization"], f"Bearer {secret}")
        assert "webhook-signature" not in request.headers
        if request.path == "/webhooks/swb" and len(seen) == 1:
            return web.Response(body=b"x" * 256_000)
        raise web.HTTPTemporaryRedirect(location="/redirected")

    monkeypatch.setenv(ENV, secret)
    caplog.set_level(logging.DEBUG)
    async with receiver(handle) as local:
        write_manifest(tmp_path, monkeypatch, auth="bearer", url=local + "/webhooks/swb")
        cap = WebhookCapability()
        assert cap.available() is None
        assert await cap.invoke("wake", MESSAGE, job) == {}
        with pytest.raises(CapabilityError, match="Check the local webhook") as failure:
            await cap.invoke("wake", MESSAGE, job)
    assert seen == ["/webhooks/swb"] * 2
    assert secret not in str(failure.value) + caplog.text


async def test_webhook_reply_and_failed_delivery_through_companion(tmp_path, capy, monkeypatch, caplog):
    secret = "whsec_" + base64.b64encode(KEY).decode()
    monkeypatch.setenv(ENV, secret)
    caplog.set_level(logging.INFO)
    received = []

    async def handle(request):
        raw = await request.read()
        data = json.loads(raw)
        assert verify(request.headers, raw, KEY) == data["message_id"]
        received.append(data)
        if data["subject"] == "Keep in inbox":
            return web.Response(status=502, text=secret)
        reply = payload(await acall(http, keys["assistant"], "reply", {
            "conversation": data["handle"], "text": "Review complete.", "final": True,
        }))
        assert reply["delivered"]
        return web.Response(status=204)

    async with receiver(handle) as local:
        write_manifest(tmp_path, monkeypatch, url=local + "/webhooks/swb")
        caps, unavailable = registry(("webhook",), tmp_path)
        assert not unavailable
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            url = f"http://127.0.0.1:{listener.getsockname()[1]}"
            core = new_core(tmp_path, capy, config=base_config(version=2, blocks={"mcp": {}}, public_url=url))
            keys = {}
            for agent in ("assistant", "spare"):
                code = core.connections.mint(agent=agent, project=None, client=None, by="owner")["code"]
                keys[agent] = core.connections.redeem(code)["key"]
            server = uvicorn.Server(uvicorn.Config(create_app(core), log_config=None, access_log=False, ws="none"))
            serving = asyncio.create_task(server.serve(sockets=[listener]))
            try:
                await eventually(lambda: server.started)
                async with httpx.AsyncClient(base_url=url, trust_env=False) as http:
                    pairing_code = payload(await acall(http, STATIC_KEY, "companion_code"))["code"]
                    state = await client.pair(url, pairing_code, caps, ("webhook",), tmp_path)
                    state_path = tmp_path / "companion" / "companion.json"
                    state.save(state_path)
                    companion = asyncio.create_task(client.run(state, state_path, caps))
                    try:
                        def registered():
                            stream = core.companions._streams.get(state.companion_id)
                            return stream is not None and stream.webhook_agents == {"assistant"}

                        await eventually(registered)
                        other = payload(await acall(http, STATIC_KEY, "send", {"to": "agent:spare", "task": "Other route."}))
                        out = await core.send(Principal("spare", "test:spare", "key", trust="external"),
                                              to="agent:assistant", task="Please review 火.")
                        assert other["delivered"] and out["delivered"]
                        await eventually(lambda: core.inbox.handle(out["handle"])["status"] == "answered")
                        [item] = core.inbox.read(owner="assistant", advance=False)["items"]
                        assert received == [{
                            "type": "swb.message", "agent": "assistant", "conversation": out["handle"], "handle": out["handle"],
                            "message_id": item["message_id"], "from": item["from"], "subject": item["subject"], "text": item["text"],
                            "reply": f'Call the SwB reply tool with conversation="{out["handle"]}" and your answer.',
                        }]
                        assert "Please review 火." in item["text"]
                        assert "[swb from " in item["text"]
                        result = payload(await acall(http, keys["spare"], "result", {"conversation": out["handle"]}))
                        assert "Review complete." in result["final"]["text"]

                        failed = payload(await acall(http, STATIC_KEY, "send", {
                            "to": "agent:assistant", "task": "Read in the mailbox.", "title": "Keep in inbox",
                        }))
                        await eventually(lambda: core.audit.recent(action="companion_invoke", outcome="failed"))
                        assert len(received) == 2 and received[-1]["handle"] == failed["handle"]
                        inbox = payload(await acall(http, keys["assistant"], "inbox", {"peek": True}))
                        assert failed["handle"] in {item["handle"] for item in inbox["items"]}
                        assert core.inbox.handle(failed["handle"])["status"] == "delivered"
                        assert secret not in json.dumps(core.audit.recent()) + caplog.text + state_path.read_text()
                    finally:
                        companion.cancel()
                        with suppress(asyncio.CancelledError):
                            await companion
            finally:
                server.should_exit = True
                await asyncio.wait_for(serving, 5)
