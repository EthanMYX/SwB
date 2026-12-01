"""Addressing versus SwB's recipient transports, with fake external peers.

The mailbox matrix covers slug, agent prefix, alias, a captain-named alias,
owner, route, reply, forward, connect handoff, inbound and watch. A canonical
block address also selects a routine or mailbox-mode dot. SSE and Muse have
no native address, so a canonical mailbox-mode dot tests the same readers.
The SSE plugin feed intentionally excludes watch digests; that case checks
mailbox storage, the stuck notice and delivery of the next ordinary item.

The reserved literal "captain" selects only a unique native Captain, never
an agent mailbox or local session. Native Capy and companion dispatch use
their own discovered slug, alias, canonical address, forward and inbound
paths. Neither is selected by an agent prefix, owner resolution, a mailbox
reply, a forwarded final copy, or a watch digest. Capy additionally supports
a native route and reply; local sessions have no native route or reply verb.
Connect handoff below tests pairing and a subsequent explicit send: pairing
alone creates neither a message nor a native subscription, thread or session.
There is no ADE, OpenClaw, or personal-agent-specific wake adapter; generic
agents use the mailbox readers in this matrix. Channel relay and provider
outbound are separate from recipient wakes.
Native channel events without a mailbox handle never enter the mailbox
invariant. All other mailbox forms have a test with no live reader.

Routine retries prove provider acceptance, with one successful fire per
handle; MCP retry proves a stable event ID, not receiver-side dedupe. SSE
resume uses a cursor, not an end-to-end ACK; Muse polls and ACKs mailbox
items rather than retrying a POST. Companion jobs are stream-local rather
than a durable retry queue, and Capy native reply lacks delegate's send
dedupe. Provider retry/failure detail belongs to the transport-specific
suites; a successful fake response does not prove that an agent executed.
"""

import asyncio
import json
from contextlib import aclosing, asynccontextmanager
from dataclasses import replace
from types import SimpleNamespace

import httpx
import pytest

from conftest import CAPTAIN, CAPTAIN_CODE, PUBLIC, Clock, acall, base_config, default_env, eventually, new_core, payload, principal
from switchboard.app import create_app
from switchboard.chat import Incoming
from switchboard.delivery_health import push_receipts
from test_mcp_events import Receiver, params, pending, subscribe

TASK = "Review the matrix."
ALIAS = "matrix-alias"
CAPTAIN_ALIAS = "captain-review"
ROUTINE = "matrix-routine"
DOT = "matrix-dot"
CHANNEL = "-1001111111111"
SENDER = principal("capy")
FORWARDER = principal("second")
MAILBOX_FORMS = ("slug", "agent", "alias", "captain-alias", "canonical", "owner", "route", "reply", "forward",
                 "forward-final", "connect", "channel", "watch")


MAILBOX_CASES = [
    pytest.param(transport, form, id=f"{transport}-{form}")
    for transport in ("claude", "grok", "events", "sse", "muse")
    for form in (*MAILBOX_FORMS, *(("channel-native",) if transport in ("claude", "grok") else ()))
]


@pytest.fixture
async def matrix(tmp_path, capy):
    @asynccontextmanager
    async def build(agent, *, blocks=None, canonical=None):
        enabled = {"mcp": {}, "telegram": {"spaces": {"home": {"chats": [int(CHANNEL)], "owner_ids": [222222]}}},
                   **(blocks or {})}
        aliases = {ALIAS: canonical or f"agent:{agent}", CAPTAIN_ALIAS: f"agent:{agent}"}
        cfg = base_config(version=2, blocks=enabled, targets={"aliases": aliases})
        env = {**default_env(), f"SWITCHBOARD_KEY_{agent.upper().replace('-', '_')}": "m" * 32,
               "MATRIX_ROUTINE_TOKEN": "fixture-token", "MATRIX_WEBHOOK_URL": "https://receiver.example.test/grok",
               "MATRIX_WEBHOOK_SECRET": "fixture-secret"}
        core = new_core(tmp_path, capy, config=cfg, env=env, clock=Clock())
        app = create_app(core)
        started, stop = asyncio.Event(), asyncio.Event()

        async def lifespan():
            async with app.starlette.router.lifespan_context(app.starlette):
                started.set()
                await stop.wait()

        task = asyncio.create_task(lifespan())
        try:
            await eventually(started.is_set)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=PUBLIC) as client:
                yield core, client, app
        finally:
            stop.set()
            await task

    return build


def route(core, destination, target, *, agent=None):
    core.routes.set(destination=destination, agent=agent, project=None, target=target, defaults=None,
                    allow_override=True, note="", by="matrix")


async def pair(core, client, agent):
    before = core.inbox.head()
    code = core.connections.mint(agent=agent, project=None, client=None, by="owner")["code"]
    response = await client.post("/connect", json={"code": code})
    assert response.status_code == 200 and response.json()["agent"] == agent
    assert core.inbox.head() == before
    assert (await client.post("/connect", json={"code": code})).status_code == 400
    return response.json()["key"]


async def inbound(core, target):
    chat = core.blocks["telegram"]
    chat.spaces["home"] = replace(chat.spaces["home"], default_target=target)
    await chat.refresh()
    msg = Incoming(space="home", channel=CHANNEL, message="100", user="222222", text=TASK, mention=True)
    event = await chat.ingest(msg)
    assert event["target"] == target
    assert await chat.ingest(msg) is None
    row = core.store.one("SELECT handle FROM chat_relays")
    return row["handle"] if row else None


async def deliver(core, client, agent, form, *, slug=None, canonical=None):
    to = f"agent:{agent}"
    if form == "slug":
        return (await core.send(SENDER, to=slug or agent, task=TASK))["handle"]
    if form == "agent":
        return (await core.send(SENDER, to=to, task=TASK))["handle"]
    if form in ("alias", "captain-alias", "canonical"):
        target = {"alias": ALIAS, "captain-alias": CAPTAIN_ALIAS, "canonical": canonical}[form]
        return (await core.send(SENDER, to=target, task=TASK))["handle"]
    if form == "owner":
        route(core, "agent", {"agent": agent}, agent="owner")
        return (await core.send(SENDER, to="agent:owner", task=TASK))["handle"]
    if form == "route":
        route(core, "agent", {"agent": agent}, agent=SENDER.source)
        return (await core.send(SENDER, task=TASK))["handle"]
    if form == "reply":
        original = (await core.send(principal(agent), to="agent:second", task="Original"))["handle"]
        reply = await core.verb(FORWARDER, "reply", original, text=TASK)
        assert reply["in_reply_to"] == original
        return reply["handle"]
    if form == "forward":
        original = (await core.send(SENDER, to="agent:second", task="Original"))["handle"]
        forwarded = (await core.send(FORWARDER, to=to, task=TASK, forward=original))["handle"]
        assert core.inbox.handle(forwarded)["meta"]["forward_of"] == original
        return forwarded
    if form == "forward-final":
        original = (await core.send(principal(agent), to="agent:second", task="Original"))["handle"]
        child = (await core.send(FORWARDER, to="agent:capy", task="Forwarded", forward=original))["handle"]
        for _ in range(2):
            await core.verb(SENDER, "reply", child, text=TASK)
        copies = [i for i in core.inbox.read(owner=agent, since=0, advance=False)["items"] if i.get("in_reply_to") == original]
        [copy] = copies
        return copy["handle"]
    if form == "connect":
        key = await pair(core, client, "matrix-sender")
        return payload(await acall(client, key, "send", {"to": to, "task": TASK}))["handle"]
    if form == "channel":
        relayed = await inbound(core, to)
        if relayed:
            return relayed
        [event] = core.inbox.read(owner=agent, since=0, advance=False)["items"]
        assert event["kind"] == "telegram_event"
        return event["handle"]
    if form == "channel-native":
        handle = await inbound(core, canonical)
        assert handle is not None
        return handle
    assert form == "watch"
    watch_target = canonical if canonical and ":routine:" in canonical else to
    args = ("telegram", "home", CHANNEL, "100", "333333", "Visitor", TASK, None, watch_target)
    assert core.modes.watch(*args) is True
    assert core.modes.watch(*args) is False
    core.clock.t += core.modes.digest_s
    assert core.modes.flush() == 1
    assert core.modes.flush() == 0
    [digest] = core.inbox.read(owner=agent, since=0, advance=False)["items"]
    assert digest["kind"] == "watch_digest" and digest["count"] == 1
    assert TASK in digest["items"][0]["excerpt"]
    return digest["handle"]


async def bind_routine(core, transport, monkeypatch):
    block = core.blocks[f"{transport}-routine"]
    requests, backoffs = [], []

    def post(data):
        requests.append(data)
        return 503 if len(requests) == 1 else 200

    async def sleep(delay):
        backoffs.append(delay)
        core.clock.t += delay

    if transport == "claude":
        from switchboard.blocks import claude_routine

        await block.http.aclose()
        block.http = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(post(request.content), json={}),
        ))
        monkeypatch.setattr(claude_routine, "sleep", sleep)
    else:
        from switchboard.blocks import grok_routine

        @asynccontextmanager
        async def grok_post(_url, *, data, headers, allow_redirects):
            yield SimpleNamespace(status=post(data), headers={})

        async def close():
            pass

        block.http = SimpleNamespace(post=grok_post, close=close)
        monkeypatch.setattr(grok_routine, "sleep", sleep)
    return requests, backoffs


async def frame(messages, event):
    async with asyncio.timeout(3):
        while True:
            response = await messages.get()
            assert response["type"] == "http.response.body" and response["more_body"]
            lines = response["body"].decode().splitlines()
            if f"event: {event}" in lines:
                data = json.loads(next(line[6:] for line in lines if line.startswith("data: ")))
                if event == "item":
                    assert f"id: {data['cursor']}" in lines
                return data


@asynccontextmanager
async def feed(app, key, *, after=None):
    headers = [(b"authorization", f"Bearer {key}".encode())]
    if after is not None:
        headers.append((b"last-event-id", str(after).encode()))
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET",
             "scheme": "https", "path": "/inbox/events", "query_string": b"", "headers": headers,
             "server": ("switchboard.example.test", 443), "client": ("127.0.0.1", 1)}
    messages = asyncio.Queue()
    disconnected = asyncio.Event()

    async def receive():
        await disconnected.wait()
        return {"type": "http.disconnect"}

    task = asyncio.create_task(app(scope, receive, messages.put))
    try:
        start = await asyncio.wait_for(messages.get(), 3)
        assert start["type"] == "http.response.start" and start["status"] == 200
        assert dict(start["headers"])[b"content-type"].startswith(b"text/event-stream")
        yield await frame(messages, "ready"), messages
    finally:
        disconnected.set()
        await asyncio.wait_for(task, 3)


async def observe_sse(core, client, app, agent, form, canonical):
    key = await pair(core, client, agent)
    async with feed(app, key) as (ready, messages):
        assert ready["agent"] == agent
        handle = await deliver(core, client, agent, form, canonical=canonical)
        if form == "watch":
            marker = (await core.send(SENDER, to=f"agent:{agent}", task="After digest"))["handle"]
            assert (await frame(messages, "item"))["handle"] == marker
            await eventually(lambda: bool(push_receipts(core, marker)))
            assert not push_receipts(core, handle)
            core.clock.t += core.cfg.stuck_handle_s
            core.maintain_delivery_notices()
            assert [row["handle"] for row in core.stuck_handles()] == [handle]
            assert [notice["key"] for notice in core.agent_notices()] == [f"stuck:{agent}"]
            assert not core.owner_notices()
            core.clock.t += core.cfg.stuck_handle_s
            core.maintain_delivery_notices()
            assert [notice["key"] for notice in core.owner_notices()] == [f"stuck:{agent}"]
            return handle
        item = await frame(messages, "item")
        assert item["handle"] == handle
        if item["kind"] != "telegram_event":
            await eventually(lambda: [r["transport"] for r in push_receipts(core, handle)] == ["sse"])
    async with feed(app, key, after=ready["cursor"]) as (_, messages):
        assert await frame(messages, "item") == item
    async with feed(app, key, after=item["cursor"]) as (_, messages):
        marker = (await core.send(SENDER, to=f"agent:{agent}", task="After reconnect"))["handle"]
        assert (await frame(messages, "item"))["handle"] == marker
    return handle


async def observe_events(core, client, agent, form, *, slug, canonical):
    key = await pair(core, client, agent)
    receiver = Receiver()
    receiver.answers = [503, 204]
    events = receiver.bind(core)
    assert (await subscribe(client, params(mailbox=agent), token=key))["result"]["id"]
    handle = await deliver(core, client, agent, form, slug=slug, canonical=canonical)
    await eventually(lambda: len(receiver.calls) == 2)
    [job] = pending(core)
    assert job["attempts"] == 1
    core.clock.t = job["next_at"]
    events.wake.set()
    await eventually(lambda: len(receiver.calls) == 3 and not pending(core))
    ((first, event), (retry, retry_event)) = receiver.calls[1:]
    assert first.content == retry.content and event == retry_event
    item = payload(await acall(client, key, "get_message", {"message_id": event["data"]["message_id"]}))
    assert event["data"] == {"mailbox_id": agent, "message_id": item["message_id"], "conversation": handle, "kind": item["kind"]}
    if item["kind"] != "telegram_event":
        assert [r["transport"] for r in push_receipts(core, handle)] == ["mcp_events"]
    return handle


async def observe_muse(core, client, agent, form, canonical):
    key = await pair(core, client, agent)
    setup = payload(await acall(client, key, "muse_hook_setup"))
    path = next(line for line in setup["script"].splitlines() if line.startswith("URL="))[5:-1].removeprefix(PUBLIC)
    before = await client.get(path)
    assert before.json() == {"pending": 0, "cursor": 0}
    handle = await deliver(core, client, agent, form, canonical=canonical)
    state = await client.get(path, headers={"If-None-Match": before.headers["etag"]})
    [item] = payload(await acall(client, key, "inbox", {"peek": True}))["items"]
    assert item["handle"] == handle and state.json() == {"cursor": item["cursor"], "pending": 1}
    assert (await client.get(path, headers={"If-None-Match": state.headers["etag"]})).status_code == 304
    assert payload(await acall(client, key, "inbox_ack", {"cursor": item["cursor"]}))["cursor"] == item["cursor"]
    assert (await client.get(path)).json()["pending"] == 0
    return handle


@pytest.mark.parametrize("transport,form", MAILBOX_CASES)
async def test_mailbox_delivery_matrix(matrix, monkeypatch, transport, form):
    agent = {"events": "chatgpt", "sse": "claude-code"}.get(transport, transport)
    blocks, slug, canonical = {}, None, None
    if transport in ("claude", "grok"):
        config = ({"routine_id": "trig_MATRIX", "token_env": "MATRIX_ROUTINE_TOKEN"} if transport == "claude" else
                  {"url_env": "MATRIX_WEBHOOK_URL", "secret_env": "MATRIX_WEBHOOK_SECRET"})
        blocks[f"{transport}-routine"] = {"routines": {ROUTINE: config}}
        slug, canonical = ROUTINE, f"{transport}-routine:routine:{ROUTINE}"
    else:
        blocks["dots"] = {"delivery": "mailbox", "dots": {DOT: {"mailbox": agent}}}
        slug, canonical = DOT if transport == "events" else None, f"dots:dot:{DOT}"
    async with matrix(agent, blocks=blocks) as (core, client, app):
        if transport in ("claude", "grok"):
            requests, backoffs = await bind_routine(core, transport, monkeypatch)
            handle = await deliver(core, client, agent, form, slug=slug, canonical=canonical)
            channel_event = form == "channel" and core.inbox.handle(handle)["destination"] == "telegram"
            if channel_event:
                claim = core.store.one("SELECT cursor, open FROM chat_wakes WHERE handle = ?", (handle,))
                assert claim["open"] == 1
                assert await core.wake_chat_item(core.blocks["telegram"].principal, handle, claim["cursor"]) == {}
            else:
                await eventually(lambda: core.inbox.handle(handle)["state"].get("routine_wake") == "fired")
                assert (await core.wake_mailbox(handle))["already_fired"]
            assert len(requests) == 2 and requests[0] == requests[1] and backoffs == [0.25]
            assert handle.encode() in requests[0]
            if form in ("owner", "watch"):
                assert TASK.encode() not in requests[0]
        elif transport == "events":
            handle = await observe_events(core, client, agent, form, slug=slug, canonical=canonical)
        elif transport == "sse":
            handle = await observe_sse(core, client, app, agent, form, canonical)
        else:
            handle = await observe_muse(core, client, agent, form, canonical)
        assert core.inbox.handle(handle)["owner"] == agent
        [row] = core.store.q("SELECT kind, data FROM inbox WHERE handle = ?", (handle,))
        expected = {"channel": {"telegram_event", "message"}, "watch": {"watch_digest"}}
        assert row["kind"] in expected.get(form, {"message"})
        assert TASK in row["data"]


@pytest.mark.parametrize("form", [form for form in MAILBOX_FORMS if form != "channel"])
async def test_matrix_reports_mailbox_delivery_without_a_reader(matrix, form):
    agent = "muse"
    canonical = f"dots:dot:{DOT}"
    blocks = {"dots": {"delivery": "mailbox", "dots": {DOT: {"mailbox": agent}}}}
    async with matrix(agent, blocks=blocks, canonical=canonical) as (core, client, _):
        handle = await deliver(core, client, agent, form, canonical=canonical)
        core.clock.t += core.cfg.stuck_handle_s
        for notices in (core.agent_notices, core.owner_notices):
            for _ in range(2):
                core.maintain_delivery_notices()
                rows = [row for row in core.stuck_handles() if row["agent"] == agent]
                assert [(row["handle"], row["reason"]) for row in rows] == [(handle, "no_pickup")]
                assert sum(notice["key"] == f"stuck:{agent}" for notice in notices()) == 1
            core.clock.t += core.cfg.stuck_handle_s
        core.inbox.read(owner=agent, handle=handle, reader=agent)
        core.maintain_delivery_notices()
        assert all(row["handle"] != handle for row in core.stuck_handles())
        assert all(notice["key"] != f"stuck:{agent}" for notice in (*core.agent_notices(), *core.owner_notices()))


@pytest.mark.parametrize("form", ["slug", "alias", "captain", "canonical", "route", "reply", "forward", "channel"])
async def test_capy_native_delivery_matrix(matrix, capy, monkeypatch, form):
    capy.captains[:] = capy.captains[:1]
    sent, handler = [], capy.handler

    async def throttled(request):
        if request.method == "POST" and request.url.path.endswith(f"/{CAPTAIN}/message") and TASK.encode() in request.content:
            sent.append(request.content)
            if len(sent) == 1:
                return httpx.Response(429, headers={"retry-after": "0"})
        return await handler(request)

    monkeypatch.setattr(capy, "handler", throttled)
    address = f"capy:captain:{CAPTAIN}"
    async with matrix("capy", blocks={"capy": {}}, canonical=address) as (core, _, _):
        to = {"slug": CAPTAIN_CODE.lower(), "alias": ALIAS, "captain": "captain", "canonical": f"capy:thread:{CAPTAIN}"}.get(form, address)
        if form == "channel":
            handle = await inbound(core, address)
        elif form == "reply":
            original = (await core.send(FORWARDER, to=address, task="Original"))["handle"]
            await core.verb(FORWARDER, "reply", original, text=TASK)
            handle = original
        else:
            kwargs = {}
            if form == "route":
                route(core, "capy", {"captain": CAPTAIN}, agent=FORWARDER.source)
                to = None
            if form == "forward":
                kwargs["forward"] = (await core.send(SENDER, to="agent:second", task="Original"))["handle"]
            handle = (await core.send(FORWARDER, to=to, task=TASK, **kwargs))["handle"]
            if form not in ("forward",):
                assert (await core.send(FORWARDER, to=to, task=TASK, **kwargs))["handle"] == handle
        record = core.inbox.handle(handle)
        assert record["ref"] == CAPTAIN and record["destination"] == "capy"
        posts = [body for method, path, body in capy.requests if method == "POST" and path.endswith(f"/{CAPTAIN}/message")]
        assert len(posts) == (2 if form == "reply" else 1) and TASK in posts[-1]["text"]
        assert len(sent) == 2 and sent[0] == sent[1]
        assert posts[-1]["clientKey"]
        assert not core.inbox.read(owner="capy", since=0, advance=False)["items"]


@pytest.mark.parametrize("form", ["slug", "alias", "canonical", "forward", "channel"])
async def test_companion_native_delivery_matrix(matrix, form):
    async with matrix("claude-code") as (core, _, _):
        companions = core.companions
        code = companions.mint(PUBLIC, origin="test", source="owner", client="matrix")["code"]
        paired = companions.pair({"code": code, "name": "Matrix device", "platform": "linux", "capabilities": [
            {"id": "herdr", "version": "1", "title": "Herdr", "actions": ["prompt"]},
        ]}, client="matrix")
        device_id = paired["companion_id"]
        linked = companions.authenticate(paired["device_key"])
        async with aclosing(companions.events(device_id, 3600)) as jobs:
            assert await anext(jobs) == ("ping", "{}")
            await companions.emit(linked, {"capability": "herdr", "kind": "herdr.session", "payload": {
                "harness": "herdr", "session": "pane_1", "agent": "claude", "name": "Matrix", "state": "idle",
            }})
            [target] = await core.targets(block="local")
            [slug] = target["slugs"]
            address = target["address"]
            core.cfg.targets["aliases"][ALIAS] = address
            kwargs = {}
            if form == "forward":
                kwargs["forward"] = (await core.send(SENDER, to="agent:second", task="Original"))["handle"]
            to = {"slug": slug, "alias": ALIAS}.get(form, address)
            async with asyncio.timeout(3), asyncio.TaskGroup() as group:
                if form == "channel":
                    delivery = group.create_task(inbound(core, address))
                else:
                    delivery = group.create_task(core.send(FORWARDER, to=to, task=TASK, **kwargs))
                event, data = await anext(jobs)
                job = json.loads(data)
                assert event == "job" and (job["capability"], job["action"]) == ("herdr", "prompt")
                assert job["args"]["session"] == "pane_1" and TASK in job["args"]["text"]
                handle = job["args"]["conversation"]
                [item] = core.inbox.read(owner="claude-code", advance=False)["items"]
                assert item["handle"] == handle
                await companions.result(device_id, {"job_id": job["job_id"], "ok": True, "result": {}})
            out = delivery.result()
            if form == "channel":
                assert out == handle
            else:
                assert out["woke"] and out["delivered"] and out["handle"] == handle
