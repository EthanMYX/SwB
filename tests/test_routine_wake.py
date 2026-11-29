import json
from contextlib import asynccontextmanager
from email.utils import formatdate
from types import SimpleNamespace

import aiohttp
import httpx
import pytest

from conftest import Clock, base_config, default_env, principal
from switchboard.blocks import claude_routine, grok_routine

SECRET_MARKER = "mock-private-provider-details"
CLOCK_START = Clock().t


@pytest.fixture
def wake(amake, monkeypatch):
    async def build(provider, *replies, when_posting=None):
        clock = Clock()
        module = claude_routine if provider == "claude" else grok_routine
        routine = ({"routine_id": "trig_MOCK", "token_env": "TEST_ROUTINE_TOKEN"} if provider == "claude" else
                   {"url_env": "TEST_WEBHOOK_URL", "secret_env": "TEST_WEBHOOK_KEY"})
        core, _ = await amake(base_config(version=2, blocks={"mcp": {}, f"{provider}-routine": {"routines": {provider: routine}}}),
                              {**default_env(), "TEST_ROUTINE_TOKEN": "mock-routine-token",
                               "TEST_WEBHOOK_URL": "https://example.test/incoming", "TEST_WEBHOOK_KEY": "mock-webhook-key"},
                              clock=clock)
        block = core.blocks[f"{provider}-routine"]
        sent, delays = [], []
        responses = iter(replies)

        async def sleep(delay):
            row, = core.store.q("SELECT state FROM handles WHERE owner = ?", (provider,))
            assert json.loads(row["state"])["routine_wake_started"] == 0
            if provider == "claude":
                assert not core.store.q("SELECT 1 FROM routine_pickups WHERE picked_at IS NULL")
            delays.append(delay)
            clock.t += delay

        def response(body):
            row, = core.store.q("SELECT state FROM handles WHERE owner = ?", (provider,))
            assert json.loads(row["state"])["routine_wake_started"] == 1
            sent.append(body)
            if when_posting:
                when_posting(core, block, body)
            value = next(responses)
            if value == "connect":
                raise (httpx.ConnectError(SECRET_MARKER) if provider == "claude" else aiohttp.ConnectionTimeoutError(SECRET_MARKER))
            if value == "response_lost":
                raise (httpx.ReadTimeout(SECRET_MARKER) if provider == "claude" else aiohttp.ServerDisconnectedError(SECRET_MARKER))
            if value == "paused":
                return 403, {}, "this project is paused"
            status, headers = value if isinstance(value, tuple) else (value, {})
            return status, headers, SECRET_MARKER

        if provider == "claude":
            def handler(request):
                status, headers, message = response(json.loads(request.content))
                return httpx.Response(status, headers=headers, json={"detail": message})

            await block.http.aclose()
            block.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        else:
            @asynccontextmanager
            async def post(url, *, headers, data, allow_redirects):
                status, response_headers, _ = response(json.loads(data))
                yield SimpleNamespace(status=status, headers=httpx.Headers(response_headers))

            async def close():
                pass

            block.http = SimpleNamespace(post=post, close=close)
        monkeypatch.setattr(module, "sleep", sleep)
        out = await core.send(principal("capy"), to=provider, task="Check the routine.")
        return core, out, sent, delays

    return build


@pytest.mark.parametrize("provider", ["claude", "grok"])
@pytest.mark.parametrize("replies,delays,attempts,outcome,reason", [
    (("connect", 200), [0.25], 2, None, None),
    (("connect", "connect", "connect", 200), [0.25, 0.5], 3, "failed", "connect_failed"),
    (((429, {"Retry-After": "2"}), 200), [2], 2, None, None),
    (((429, {"Retry-After": formatdate(CLOCK_START + 3, usegmt=True)}), 200), [3], 2, None, None),
    (((429, {"Retry-After": "999"}), 200), [], 1, "failed", "rate_limited"),
    (((429, {"Retry-After": "invalid"}), 429, 429, 200), [0.25, 0.5], 3, "failed", "rate_limited"),
    ((503, 503, 200), [0.25, 0.5], 3, None, None),
    ((503, 503, 503, 200), [0.25, 0.5], 3, "failed", "provider_error"),
    ((500, 200), [], 1, "ambiguous", "provider_error"),
    ((502, 200), [], 1, "ambiguous", "provider_error"),
    ((504, 200), [], 1, "ambiguous", "provider_error"),
    (("response_lost", 200), [], 1, "ambiguous", "request_unconfirmed"),
    ((429, "response_lost", 200), [0.25], 2, "ambiguous", "request_unconfirmed"),
    ((401, 200), [], 1, "failed", "http_refused"),
])
async def test_provider_retries_stay_bounded_and_preserve_unknown_outcomes(wake, caplog, provider, replies, delays, attempts, outcome, reason):
    core, out, sent, slept = await wake(provider, *replies)
    assert out["delivered"] and out["fired"] is (outcome is None)
    assert out["outcome"] == (outcome or "fired") and out.get("reason") == reason
    assert "routine_state" not in out
    assert len(sent) == attempts and all(body == sent[0] for body in sent)
    assert slept == delays
    assert SECRET_MARKER not in caplog.text
    assert SECRET_MARKER not in json.dumps([out, core.status(), core.audit.recent()])


@pytest.mark.parametrize("bare_reply,outcome,retained", [
    (200, None, True), (401, "failed", False), (504, "ambiguous", True), ("response_lost", "ambiguous", True),
])
async def test_claude_stages_pickup_before_bare_post(wake, bare_reply, outcome, retained):
    def examine(core, block, body):
        if body:
            assert not core.store.q("SELECT 1 FROM routine_pickups")
            return
        row, = core.store.q("SELECT * FROM routine_pickups")
        assert "Check the routine." in row["text"]
        if bare_reply == 200:
            assert block.pickup("claude", "claude")["conversation"] == row["handle"]

    core, out, sent, delays = await wake("claude", "paused", bare_reply, 200, when_posting=examine)
    assert len(sent) == 2 and sent[1] == {} and not delays
    assert out["fired"] is (outcome is None) and out["outcome"] == (outcome or "fired")
    assert bool(out.get("woken_without_text")) is (outcome is None)
    rows = core.store.q("SELECT handle, picked_at FROM routine_pickups")
    assert bool(rows) is retained
    if retained:
        assert rows[0]["handle"] == out["conversation"]
        assert (rows[0]["picked_at"] is not None) is (outcome is None)


async def test_claude_bare_retry_shares_budget_with_text_post(wake):
    core, out, sent, delays = await wake("claude", "connect", "paused", 503, 503, 200)
    assert out["outcome"] == "failed" and out["reason"] == "provider_error"
    assert len(sent) == 4 and sent[0] == sent[1] and sent[2:] == [{}, {}]
    assert delays == [0.25, 0.5]
    assert not core.store.q("SELECT 1 FROM routine_pickups")
