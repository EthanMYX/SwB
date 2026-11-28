import asyncio
import json
from unittest.mock import AsyncMock

import pytest
import yaml
from starlette.testclient import TestClient

from conftest import OWNER, PUBLIC, STATIC_KEY, access_verifier, base_config
from switchboard.app import create_app
from switchboard.auth import Principal
from switchboard.blocks import BlockError, Call
from switchboard.blocks import imessage
from switchboard.chat import Incoming
from switchboard.companion.state import CompanionError
from switchboard.core import Switchboard
from switchboard.imessage import AUTOMATION, FULL_DISK_ACCESS

CID = "cmp_" + "1" * 24
PHONE = "+12025550123"
STRANGER = "+12025550124"
URL = "/api/connections/imessage"


class FakeCompanions:
    def __init__(self):
        self.rows = [{"id": CID, "name": "Test Mac", "platform": "darwin", "online": True, "capabilities": ["imessage"]}]
        self.calls = []
        self.progress = None
        self.watching = asyncio.Event()
        self.ready = True
        self.send_error = None

    def list(self):
        return self.rows

    async def invoke(self, cid, capability, action, args, timeout_s=30, on_progress=None):
        assert (cid, capability) == (CID, "imessage")
        self.calls.append((action, args, timeout_s))
        if action == "status":
            return {"ready": self.ready, "cursor": 5}
        if action == "send":
            if self.send_error:
                raise CompanionError(self.send_error)
            return {"sent": True}
        assert action == "watch"
        self.progress = on_progress
        self.watching.set()
        await asyncio.Future()


@pytest.fixture
def build(tmp_path):
    def start(**opts):
        path = tmp_path / "switchboard.yaml"
        path.write_text(yaml.safe_dump(base_config(version=2, blocks={
            "mcp": {}, "imessage": {"use": "imessage", "handles": ["1 (202) 555-0123"], **opts},
        })))
        core = Switchboard(path, tmp_path / "data", env={"SWB_KEY_CLAUDE": STATIC_KEY}, access_verifier=access_verifier)
        companion = FakeCompanions()
        core.companions = companion
        return core, core.blocks["imessage"], companion

    return start


@pytest.mark.asyncio
async def test_watch_progress_is_owner_only_and_cursor_survives_restart(build, monkeypatch):
    _, block, companion = build()
    ingest = AsyncMock()
    monkeypatch.setattr(block, "ingest", ingest)

    async with block.lifespan(), asyncio.timeout(3):
        await companion.watching.wait()
        assert companion.calls == [("watch", {"after": 0, "handles": [PHONE], "max_s": 840}, 870)]
        await companion.progress({"cursor": 5})
        await companion.progress({"rowid": 6, "handle": PHONE, "text": "hello", "guid": "a", "date_unix": 123})
        await companion.progress({"rowid": 7, "handle": STRANGER, "text": "not the owner", "guid": "b", "date_unix": 456})
        await companion.progress({"rowid": 6, "handle": PHONE, "text": "duplicate", "guid": "a", "date_unix": 123})
        ingest.assert_awaited_once_with(Incoming(space="owner", channel=PHONE, user=PHONE, message="a", text="hello", dm=True))
        assert block.setup() == {"companion_name": "Test Mac", "handles": [PHONE], "last_message_at": 123}

    _, restarted, companion = build()
    async with restarted.lifespan(), asyncio.timeout(3):
        await companion.watching.wait()
        assert companion.calls[0][1]["after"] == 7
        assert restarted.setup()["last_message_at"] == 123


@pytest.mark.asyncio
async def test_post_splits_text_and_only_sends_to_the_owner(build):
    _, block, companion = build()
    text = "x" * 8001
    ids = await block.post("owner", PHONE, text)
    assert len(ids) == len(set(ids)) == 2
    sent = [args["text"] for action, args, timeout in companion.calls if action == "send" and timeout == 35]
    assert sent == [text[:8000], text[8000:]]
    assert all(args["handle"] == PHONE for _, args, _ in companion.calls)
    with pytest.raises(BlockError, match="owner handles"):
        await block.post("owner", STRANGER, "private")
    companion.send_error = AUTOMATION
    with pytest.raises(BlockError, match="Automation"):
        await block.post("owner", PHONE, "reply")
    assert block.missing() == [AUTOMATION]


@pytest.mark.asyncio
async def test_offline_backoff_and_companion_selection(build, monkeypatch):
    _, block, companion = build(companion="Test Mac")
    companion.rows[0]["online"] = False
    delays = []
    await_sleep = asyncio.sleep

    async def sleep(delay):
        delays.append(delay)
        if len(delays) == 6:
            companion.rows[0]["online"] = True
        await await_sleep(0)

    monkeypatch.setattr(imessage.asyncio, "sleep", sleep)
    assert block.missing() == ["Start SwB Companion with the iMessage capability on your Mac."]
    task = asyncio.create_task(block._listen())
    try:
        await asyncio.wait_for(companion.watching.wait(), 3)
        assert delays == [5, 10, 20, 40, 60, 60]
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task


@pytest.mark.asyncio
async def test_setup_orders_pairing_capability_handles_permissions_and_test(build):
    _, block, companion = build(handles=[])
    principal = Principal("owner", "owner", "key")

    async def setup(choose=None):
        return await block.connect_steps("imessage", principal, None, choose)

    [mac] = companion.rows
    companion.rows = []
    assert "Pair SwB Companion" in (await setup())["next"][0]["do"]
    companion.rows = [{**mac, "capabilities": []}]
    assert "--cap imessage" in (await setup())["next"][0]["do"]
    companion.rows = [mac]
    assert (await setup())["next"][0]["do"].startswith("Which phone number")
    companion.ready = False
    assert (await setup({"handles": [PHONE]}))["next"][0]["do"] == FULL_DISK_ACCESS
    companion.ready = True
    steps = (await setup())["next"]
    assert [step["by"] for step in steps] == ["you", "person", "person"]
    assert steps[0]["call"] == {"tool": "chat_main_set", "arguments": {
        "block": "imessage", "space": "owner", "chat": "", "target": "<chosen target>",
    }}
    assert steps[-1]["do"] == "Text the Mac from your iPhone to test."
    _, restarted, _ = build(handles=[])
    assert restarted.handles == (PHONE,)


@pytest.mark.asyncio
async def test_inbox_reply_is_limited_to_own_conversation(build):
    core, block, companion = build(default_target="agent:claude")
    await block._receive({"handle": PHONE, "guid": "m1", "text": "Check this"})
    ref = core.store.one("SELECT handle FROM inbox WHERE kind = 'imessage_event'")["handle"]
    call = Call(Principal("claude", "fake", "key"), core, block.name, "reply")
    await block._reply(call, ref, "reply")
    assert companion.calls[-1][1]["handle"] == PHONE
    with pytest.raises(BlockError, match="own inbox"):
        await block._reply(call, "owner:" + PHONE, "reply")
    call.principal = Principal("other", "fake", "key")
    with pytest.raises(BlockError, match="own inbox"):
        await block._reply(call, ref, "reply")


@pytest.mark.parametrize("opts", [{"handles": "invalid"}, {"handles": [True]}, {"handles": [PHONE] * 9},
                                  {"companion": 3}, {"project": []}, {"default_target": False}, {"spaces": {}}])
def test_invalid_config_is_rejected(build, opts):
    with pytest.raises(BlockError, match="blocks.imessage"):
        build(**opts)


def test_console_handles_are_owner_only_and_persist(build):
    core, _, _ = build(handles=[], connect=False)
    with TestClient(create_app(core), base_url=PUBLIC) as client:
        assert client.get(URL).status_code == 401
        assert client.patch(f"{URL}/handles", headers=OWNER, json={"handles": [PHONE]}).status_code == 403
        csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
        headers = {**OWNER, "origin": PUBLIC, "x-csrf-token": csrf}
        assert client.patch(f"{URL}/handles", headers=headers, json={"handles": ["broken"]}).status_code == 400
        response = client.patch(f"{URL}/handles", headers=headers, json={"handles": ["OWNER@EXAMPLE.TEST", PHONE]})
        assert response.json() == {"handles": ["owner@example.test", PHONE]}
        assert client.get(URL, headers=OWNER).json()["details"]["handles"] == ["owner@example.test", PHONE]
        [routing] = client.get("/api/chat-routing", headers=OWNER).json()["blocks"]
        assert routing["block"] == "imessage" and routing["caps"]["direct_only"] and routing["caps"]["owner_only"]
        selection = client.put("/api/chat-routing", headers=headers, json={"block": "imessage", "space": "owner", "chat": "", "target": "claude"})
        assert selection.status_code == 200
        assert selection.json()["spaces"][0]["main"]["level"] == "space"
    _, restarted, _ = build(handles=[])
    assert restarted.handles == ("owner@example.test", PHONE)


@pytest.mark.asyncio
async def test_owner_message_and_reply_round_trip_through_chat_core(build):
    core, block, companion = build()
    await block.refresh()
    await block._receive({"handle": STRANGER, "guid": "stranger-use", "text": "/use claude"})
    assert block.routing.main("imessage", "owner", "") is None
    await block._receive({"handle": PHONE, "guid": "owner-use", "text": "/use claude"})
    assert block.routing.main("imessage", "owner", "") == "agent:claude"
    assert companion.calls[-1][1]["text"].endswith("answers here now.")
    await block._receive({"handle": PHONE, "guid": "message-1", "text": "Please check this", "date_unix": 1600000000})
    [item] = core.store.q("SELECT handle, data FROM inbox WHERE kind = 'imessage_event'")
    event = json.loads(item["data"])
    assert event["chat_kind"] == "dm" and event["trust"] == "owner"
    assert event["raw_text"] == "Please check this"
    assert core.inbox.handle(item["handle"])["owner"] == "claude"
    call = Call(Principal("claude", "fake", "key"), core, block.name, "reply")
    await block._reply(call, item["handle"], "Checked")
    assert companion.calls[-1][1] == {"handle": PHONE, "text": f"{core.agents.label('claude')}\nChecked"}
    await block._receive({"handle": PHONE, "guid": "message-2", "text": "One more"})
    await block._reply(call, item["handle"], "Done")
    assert companion.calls[-1][1] == {"handle": PHONE, "text": "Done"}
