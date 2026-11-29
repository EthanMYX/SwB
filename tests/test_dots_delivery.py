from types import SimpleNamespace

import pytest

from conftest import base_config, principal
from switchboard.blocks import Call, BlockError
from switchboard.slack.writes import WriteError

DOT = {"id": "UDOT", "user_id": "UDOT", "slug": "fixture", "label": "Fixture"}


@pytest.fixture
async def dots(amake):
    core, _ = await amake(config=base_config(version=2, blocks={"mcp": {}, "dots": {"workspace": "test"}}))
    return core, core.blocks["dots"]


@pytest.mark.parametrize("outcome", ["sent", "failed", "pending_approval", "missing_timestamp", "exception"])
async def test_send_handle_tracks_the_gate_receipt(dots, monkeypatch, outcome):
    core, block = dots
    handle = core.inbox.new_handle()

    async def submit(*args, **kw):
        assert core.inbox.handle(handle)["status"] == "pending"
        if outcome == "exception":
            raise WriteError("fixture failure")
        if outcome == "sent":
            return {"status": "sent", "ts": "1.000000"}
        if outcome == "missing_timestamp":
            return {"status": "sent"}
        return {"status": outcome}

    engine = SimpleNamespace(gate=SimpleNamespace(submit=submit), config=SimpleNamespace(grants={}))
    monkeypatch.setattr(type(block), "slack_engine", engine)
    monkeypatch.setattr(block, "runtime", lambda: object())
    monkeypatch.setattr(block, "relay_channel", lambda: "CTEST")
    monkeypatch.setattr(block, "dot", lambda ref: DOT)
    call = Call(principal("claude"), core, block.name, "send", handle=handle)
    expected = outcome if outcome in ("sent", "pending_approval") else "failed"
    if outcome == "exception":
        with pytest.raises(BlockError, match="fixture failure"):
            await block.send(call, task="Fixture task")
    else:
        result = await block.send(call, task="Fixture task")
        assert result["posted"] == (outcome == "sent")
    assert core.inbox.handle(handle)["status"] == expected
    assert bool(core.store.one("SELECT 1 FROM dot_threads WHERE handle = ?", (handle,))) == (outcome == "sent")


async def test_dot_final_and_checkpoint_co_commit(dots, monkeypatch):
    core, block = dots
    handle = core.inbox.open_handle(owner="claude", destination="dots", ref=DOT["user_id"], project=None, title=None, meta={}, status="sent")
    core.store.x("INSERT INTO dot_threads(workspace, channel, thread_ts, handle, dot, last_ts) VALUES (?,?,?,?,?,?)",
                 ("test", "CTEST", "1.000000", handle, DOT["user_id"], "1.000000"))
    original = core.inbox._add

    def insert_then_fail(*args, **kw):
        original(*args, **kw)
        raise RuntimeError("fixture write failure")

    row = core.store.one("SELECT * FROM dot_threads")
    message = {"ts": "2.000000", "text": "Reply"}
    with monkeypatch.context() as patch:
        patch.setattr(core.inbox, "_add", insert_then_fail)
        with pytest.raises(RuntimeError, match="fixture write failure"):
            await block.deliver(row, DOT, message)
    assert core.store.one("SELECT last_ts FROM dot_threads")["last_ts"] == "1.000000"
    assert core.inbox.handle(handle)["status"] == "sent"
    assert core.inbox.read(owner="claude", since=0, advance=False)["items"] == []
    assert await block.deliver(row, DOT, message)
    assert not await block.deliver(row, DOT, message)
    assert core.store.one("SELECT last_ts FROM dot_threads")["last_ts"] == "2.000000"
    assert core.inbox.handle(handle)["status"] == "answered"
    [item] = core.inbox.read(owner="claude", since=0)["items"]
    assert item["kind"] == "final" and item["from"]["ts"] == "2.000000"


async def test_relay_storage_failure_raises_one_redacted_owner_notice(dots, monkeypatch):
    core, block = dots
    handle = core.inbox.open_handle(owner="claude", destination="dots", ref=DOT["user_id"], project=None, title=None, meta={}, status="sent")
    core.store.x("INSERT INTO dot_threads(workspace, channel, thread_ts, handle, dot, last_ts) VALUES (?,?,?,?,?,?)",
                 ("test", "CTEST", "1.000000", handle, DOT["user_id"], "1.000000"))
    monkeypatch.setattr(block, "from_dot", lambda _: DOT)
    original = core.inbox._add

    def fail(h, kind, data, **kw):
        if kind == "final":
            raise RuntimeError("private provider text")
        return original(h, kind, data, **kw)

    message = {"channel": "CTEST", "thread_ts": "1.000000", "ts": "2.000000", "text": "private message"}
    with monkeypatch.context() as patch:
        patch.setattr(core.inbox, "_add", fail)
        for _ in range(2):
            with pytest.raises(RuntimeError, match="private provider text"):
                await block.on_relay_event(None, message)
    [notice] = core.owner_notices()
    assert notice["key"] == f"dots:reply:{handle}"
    raw = core.store.one("SELECT data FROM inbox WHERE handle = ?", (notice["handle"],))
    if raw is None:
        raw = core.store.one("SELECT data FROM owner_delivery_pending WHERE handle = ?", (notice["handle"],))
    assert "private" not in raw["data"]
    assert await block.on_relay_event(None, message)
    assert not core.owner_notices()


async def test_archived_conversation_advances_timestamp_without_delivery_or_notice(dots, monkeypatch):
    core, block = dots
    handle = core.inbox.open_handle(owner="claude", destination="dots", ref=DOT["user_id"], project=None, title=None, meta={"owner_archived": True})
    core.store.x("INSERT INTO dot_threads(workspace, channel, thread_ts, handle, dot, last_ts) VALUES (?,?,?,?,?,?)",
                 ("test", "CTEST", "1.000000", handle, DOT["user_id"], "1.000000"))
    monkeypatch.setattr(block, "from_dot", lambda _: DOT)
    event = {"channel": "CTEST", "thread_ts": "1.000000", "ts": "2.000000", "text": "Archived reply"}
    assert await block.on_relay_event(None, event)
    assert core.store.one("SELECT last_ts FROM dot_threads")["last_ts"] == "2.000000"
    assert not core.store.q("SELECT 1 FROM inbox WHERE handle = ?", (handle,)) and not core.owner_notices()
