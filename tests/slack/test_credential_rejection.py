from __future__ import annotations

import asyncio
from collections import defaultdict
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock
from urllib.parse import urlsplit

import httpx
import pytest
import yaml
from slack_sdk.errors import SlackApiError
from slack_sdk.socket_mode import aiohttp as socket_mode
from slack_sdk.web.async_client import AsyncWebClient
from slackfix import AUTH, ENV, base_config

from switchboard.app import create_app
from switchboard.core import Switchboard
from test_claims import form_csrf

OWNER_KEY = "fixture-slack-owner-key-value"


@pytest.fixture
def slack(tmp_path, monkeypatch):
    @asynccontextmanager
    async def open_app(errors, *, env=None, connect=False, socket_failures=None):
        socket_opened = defaultdict(asyncio.Event)
        socket_failures = [] if socket_failures is None else socket_failures

        async def provider(client, *, http_verb, api_url, req_args):
            method = api_url.rsplit("/", 1)[1]
            token = req_args["headers"]["Authorization"].removeprefix("Bearer ")
            status, data = 200, {"ok": True}
            if method == "auth.test":
                data = AUTH.get(token, data)
            if method == "apps.connections.open":
                socket_opened[token].set()
                data = {"ok": True, "url": "wss://fixture.example/socket"}
            if (failure := errors.get((token, method))) is not None:
                status, error = failure
                data = {"ok": False, "error": error}
            return {"status_code": status, "headers": {}, "data": data}

        class FakeSocket:
            def __init__(self, *, app_token, web_client, logger, auto_reconnect_enabled=True):
                self.app_token = app_token
                self.auto_reconnect_enabled = auto_reconnect_enabled
                self.socket_mode_request_listeners = []

            async def connect(self):
                if self.app_token == "xapp-a" and socket_failures:
                    raise socket_failures.pop(0)

            async def is_connected(self):
                return True

            async def close(self):
                pass

        monkeypatch.setattr(AsyncWebClient, "_request", provider)
        monkeypatch.setattr(socket_mode, "SocketModeClient", FakeSocket)
        config = base_config()
        for workspace in config["workspaces"].values():
            del workspace["sinks"]
        path = tmp_path / "config.yaml"
        path.write_text(yaml.safe_dump({"version": 2, "blocks": {"slack": config}}))
        data = tmp_path / "data"
        settings = {"env": {"SWITCHBOARD_KEY_OWNER": OWNER_KEY, **(env or {})}, "slack_options": {"connect": connect}}
        core = Switchboard(path, data, **settings)
        for key in ("A_BOT", "A_USER", "A_APP", "B_USER", "B_APP"):
            core.claims.save_secret(key, ENV[key])
        await core.aclose()
        core = Switchboard(path, data, **settings)
        core.routes.set(destination="agent", agent="owner", project=None, target={"agent": "capy"}, defaults=None,
                        allow_override=True, note="", by="fixture")
        block = core.blocks["slack"]
        monkeypatch.setattr(block, "claim_auth_check", AsyncMock(return_value=True))
        app = create_app(core)
        async with app.starlette.router.lifespan_context(app.starlette):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://example.test") as client:
                yield core, client, socket_opened

    return open_app


async def test_slack_auth_test_flags_each_rejected_stored_identity(slack):
    errors = {("xoxb-a", "auth.test"): (200, "invalid_auth"), ("xoxp-b", "auth.test"): (200, "token_revoked")}
    async with slack(errors, env={"B_USER": "xoxp-b"}) as (core, _, _):
        assert set(core.slack.runtime("a2a").clients) == {"user"}
        rejections = {(r["name"], r["kind"]) for r in core._credential_rejections()}
        assert rejections == {("A_BOT", "slack_bot"), ("B_USER", "slack_user")}
        assert core.status()["next_steps"][0] == "Replace the A_BOT credential for slack."


async def test_slack_web_api_ignores_permissions_and_clears_an_accepted_token(slack):
    errors = {}
    async with slack(errors) as (core, _, _):
        runtime = core.slack.runtime("a2a")
        user = runtime.clients["user"]
        user.retry_handlers = []
        operation = ("xoxp-a", "chat.postMessage")
        for outcome in ((200, "missing_scope"), (200, "channel_not_found"), (429, "ratelimited"), (503, "invalid_auth")):
            errors[operation] = outcome
            with pytest.raises(SlackApiError):
                await user.chat_postMessage(channel="CWATCH001", text="Test")
            assert not core._credential_rejections()

        errors["xoxp-override", "chat.postMessage"] = (200, "invalid_auth")
        with pytest.raises(SlackApiError):
            await user.chat_postMessage(channel="CWATCH001", text="Test", token="xoxp-override")
        assert not core._credential_rejections()

        errors[operation] = (200, "token_revoked")
        for _ in range(2):
            with pytest.raises(SlackApiError):
                await user.chat_postMessage(channel="CWATCH001", text="Test")
        [rejection] = core._credential_rejections()
        assert (rejection["name"], rejection["kind"]) == ("A_USER", "slack_user")
        [notice] = core.inbox.read(owner="capy")["items"]
        assert notice["subject"] == "Replace the A_USER credential for slack."
        del errors[operation]
        await user.chat_postMessage(channel="CWATCH001", text="Test")
        assert not core._credential_rejections()


async def test_slack_socket_replaces_only_app_token_and_reconnects_live(slack):
    errors = {("xapp-a", "apps.connections.open"): (200, "invalid_auth")}
    async with slack(errors, connect=True) as (core, client, socket_opened):
        await asyncio.wait_for(socket_opened["xapp-a"].wait(), timeout=2)
        first = core.slack.runtime("a2a")
        other = core.slack.runtime("private")
        assert set(first.clients) == {"bot", "user"} and not first.connected
        [rejection] = core._credential_rejections()
        assert (rejection["name"], rejection["kind"]) == ("A_APP", "slack_app")
        [notice] = core.inbox.read(owner="capy")["items"]
        claim = urlsplit(notice["text"].splitlines()[-1]).path
        page = await client.get(claim)
        replacement = "xapp-fixture-replacement"
        saved = await client.post(claim, data={"token": replacement, "owner_key": OWNER_KEY, "csrf": form_csrf(page)})
        assert saved.status_code == 200
        await asyncio.wait_for(socket_opened[replacement].wait(), timeout=2)
        current = core.slack.runtime("a2a")
        assert current is not first and current.app_token == replacement and current.connected
        assert core.slack.runtime("private") is other
        assert {name: core.secret(name) for name in ("A_BOT", "A_USER", "B_APP")} == {
            name: ENV[name] for name in ("A_BOT", "A_USER", "B_APP")
        }
        assert not core._credential_rejections()


async def test_socket_retries_transient_auth_test_and_connect(slack):
    errors = {("xoxb-a", "auth.test"): (503, "invalid_auth")}
    failures = [ConnectionError("fixture socket handshake failure")]
    async with slack(errors, connect=True, socket_failures=failures) as (core, _, opened):
        runtime = core.slack.runtime("a2a")
        assert set(runtime.clients) == {"user"}
        assert runtime.status()["intake_health"] == "retrying"
        assert not opened["xapp-a"].is_set()
        assert not core._credential_rejections()
        del errors["xoxb-a", "auth.test"]
        async with asyncio.timeout(4):
            await opened["xapp-a"].wait()
            assert not failures
            assert not runtime.connected and runtime.status()["intake_health"] == "retrying"
            while not runtime.connected:
                await asyncio.sleep(0.01)
        assert set(runtime.clients) == {"user", "bot"}
        assert runtime.status()["intake_health"] == "connected"
        assert runtime.status()["errors"] == []


async def test_socket_refusal_is_terminal_but_transient_open_is_retried(slack):
    errors = {("xapp-a", "apps.connections.open"): (503, "invalid_auth"),
              ("xapp-b", "apps.connections.open"): (200, "invalid_auth")}
    async with slack(errors, connect=True) as (core, _, opened):
        await asyncio.wait_for(opened["xapp-a"].wait(), timeout=2)
        await asyncio.wait_for(opened["xapp-b"].wait(), timeout=2)
        transient, terminal = core.slack.runtime("a2a"), core.slack.runtime("private")
        assert transient.status()["intake_health"] == "retrying"
        assert terminal.status()["intake_health"] == "unavailable"
        del errors["xapp-a", "apps.connections.open"]
        del errors["xapp-b", "apps.connections.open"]
        async with asyncio.timeout(3):
            while not transient.connected:
                await asyncio.sleep(0.01)
        assert transient.socket.auto_reconnect_enabled is False
        assert not terminal.connected
        assert terminal.tasks[0].done()


async def test_optional_user_auth_does_not_gate_socket_with_valid_bot(slack):
    errors = {("xoxp-a", "auth.test"): (503, "temporarily_unavailable")}
    async with slack(errors, connect=True) as (core, _, opened):
        await asyncio.wait_for(opened["xapp-a"].wait(), timeout=2)
        runtime = core.slack.runtime("a2a")
        assert runtime.connected and set(runtime.clients) == {"bot"}
        assert runtime.status()["errors"] == ["user token: Slack authentication is temporarily unavailable"]
        del errors["xoxp-a", "auth.test"]
        async with asyncio.timeout(3):
            while "user" not in runtime.clients:
                await asyncio.sleep(0.01)
        assert runtime.connected and runtime.status()["errors"] == []
