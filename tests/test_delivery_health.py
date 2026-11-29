import json
from types import SimpleNamespace

import pytest

from switchboard.audit import iso
from switchboard.config import Config, ConfigError, load_config
from switchboard.delivery_health import compact_pickups, push_receipts, record_push, stuck_handles
from switchboard.inbox import Inbox
from switchboard.message_trace import message_trace
from switchboard.store import Store

from conftest import Clock, principal


@pytest.fixture
def health():
    clock = Clock()
    store = Store(":memory:", clock=clock)
    yield SimpleNamespace(cfg=Config(), clock=clock, store=store, inbox=Inbox(store))
    store.close()


async def mailbox(core, *, agent="second", project=None, status="delivered", kind="message", meta=None, state=None):
    handle = core.inbox.open_handle(owner=agent, destination="mailbox", ref="capy", project=project, title=None,
                                    meta=meta or {}, status=status, target=f"agent:{agent}")
    if state:
        core.inbox.update_handle(handle, state=state)
    item = await core.inbox.add(handle, kind, {"text": "private fixture"}) if kind is not None else None
    return handle, item


async def test_stuck_age_starts_at_publish_and_requires_an_actionable_mailbox_item(health):
    clock = health.clock
    pending, _ = await mailbox(health, project="test", status="pending_owner_route", kind=None)
    await mailbox(health, kind="context")
    await mailbox(health, kind=None)
    await mailbox(health, status="cancelled")
    await mailbox(health, status="answered")
    await mailbox(health, meta={"notice": "fixture"})
    archived, _ = await mailbox(health)
    health.store.x("UPDATE handles SET meta = '{\"owner_archived\":true}' WHERE handle = ?", (archived,))
    clock.t += 600
    health.inbox.update_handle(pending, status="delivered")
    await health.inbox.add(pending, "message", {"text": "private fixture"})
    digest, _ = await mailbox(health, agent="claude", kind="watch_digest")
    clock.t += 899
    assert stuck_handles(health) == []
    clock.t += 1
    rows = stuck_handles(health)
    assert {r["handle"] for r in rows} == {pending, digest}
    assert stuck_handles(health, handle=pending) == [{"handle": pending, "age": 900, "agent": "second",
                                                       "project": "test", "reason": "no_pickup"}]


async def test_only_recipient_pickup_successful_wake_or_push_resolves_a_stuck_handle(health):
    failed, item = await mailbox(health, state={"routine_wake": "failed"})
    ambiguous, _ = await mailbox(health, state={"routine_wake": "ambiguous"})
    active, _ = await mailbox(health, state={"routine_wake": "pending"})
    listener, _ = await mailbox(health, state={"inbox_listener_failed": True})
    await mailbox(health, state={"routine_wake": "fired"})
    await mailbox(health, state={"routine": {"fired": True}})
    health.clock.t += 900
    health.inbox.read(owner=None, reader="owner-read:owner", handle=failed)
    health.inbox.read(owner="second", handle=listener, advance=False)
    assert {r["handle"]: r["reason"] for r in stuck_handles(health)} == {
        failed: "wake_failed", ambiguous: "wake_ambiguous", active: "wake_pending", listener: "inbox_listener_failed",
    }
    health.inbox.read(owner="second", handle=ambiguous)
    record_push(health, item, "mcp_events")
    assert {r["handle"] for r in stuck_handles(health)} == {active, listener}
    health.inbox.ack("second", health.inbox.head())
    assert stuck_handles(health) == []


async def test_pickup_compaction_removes_read_items_from_indexed_watchdog_scan(health, monkeypatch):
    read, _ = await mailbox(health)
    unread, _ = await mailbox(health)
    health.inbox.read(owner="second", handle=read)
    health.clock.t += 900
    compact_pickups(health)
    assert health.inbox.handle(read)["state"]["delivery_picked_up"] == 1
    assert "delivery_picked_up" not in health.inbox.handle(unread)["state"]
    query = health.store.q

    def indexed(sql, args):
        plan = query("EXPLAIN QUERY PLAN " + sql, args)
        assert any("handles_delivery_unpicked" in row["detail"] for row in plan)
        return query(sql, args)

    monkeypatch.setattr(health.store, "q", indexed)
    assert [row["handle"] for row in stuck_handles(health)] == [unread]


async def test_delivery_index_ignores_corrupt_state_without_blocking_other_handles(health):
    invalid, _ = await mailbox(health)
    valid, _ = await mailbox(health)
    health.store.x("UPDATE handles SET state = 'invalid json' WHERE handle = ?", (invalid,))
    health.clock.t += 900
    compact_pickups(health)
    assert [row["handle"] for row in stuck_handles(health)] == [valid]


async def test_push_receipt_persists_and_duplicate_push_keeps_first_time(tmp_path):
    clock = Clock()
    path = tmp_path / "switchboard.db"
    core = SimpleNamespace(cfg=Config(), clock=clock, store=Store(path, clock=clock))
    core.inbox = Inbox(core.store)
    handle, item = await mailbox(core)
    record_push(core, item, "sse")
    first = clock.t
    core.store.close()

    clock.t += 900
    core.store = Store(path, clock=clock)
    try:
        record_push(core, item, "sse")
        record_push(core, item, "mcp_events")
        record_push(core, item + 1, "sse")
        assert push_receipts(core, handle) == [{"transport": "sse", "at": iso(first)},
                                               {"transport": "mcp_events", "at": iso(clock.t)}]
        assert stuck_handles(core) == []
    finally:
        core.store.close()


async def test_trace_shows_current_health_without_provider_details_or_notice(amake):
    clock = Clock()
    core, _ = await amake(clock=clock)
    handle = (await core.agent_send(principal(), to="second", text="private fixture", _wake=False))["handle"]
    item = core.store.one("SELECT id FROM inbox WHERE handle = ?", (handle,))["id"]
    core.inbox.update_handle(handle, state={"routine_wake": "failed", "routine_wake_at": clock.t,
                                            "routine_wake_target": "private target", "routine_wake_reason": "private reason"})
    wake = {"status": "failed", "at": iso(clock.t)}
    clock.t += 900
    trace = message_trace(core, handle)
    assert trace["routine_wake"] == wake and trace["stuck"]["reason"] == "wake_failed"
    assert "private" not in json.dumps(trace)
    assert not core.owner_notices()
    record_push(core, item, "sse")
    trace = message_trace(core, handle)
    assert trace["routine_wake"] == wake and "stuck" not in trace
    assert trace["push_receipts"] == [{"transport": "sse", "at": iso(clock.t)}]


async def test_poll_receipt_does_not_cover_a_digest_that_changed_during_send(health):
    handle, item = await mailbox(health, kind="watch_digest")
    health.store.x("UPDATE inbox SET data = json_set(data, '$.count', 2) WHERE id = ?", (item,))
    record_push(health, item, "poll", digest_count=1)
    assert push_receipts(health, handle) == []
    record_push(health, item, "poll", digest_count=2)
    assert push_receipts(health, handle) == [{"transport": "poll", "at": iso(health.clock.t)}]


@pytest.mark.parametrize("value", ["0", "-1", "false", "1.5", "null", '"900"'])
def test_stuck_handle_config_rejects_invalid_intervals(tmp_path, value):
    path = tmp_path / "switchboard.yaml"
    path.write_text(f"stuck_handle_s: {value}\n")
    with pytest.raises(ConfigError, match="stuck_handle_s"):
        load_config(path, env={})
    path.write_text("stuck_handle_s: 1800\n")
    assert load_config(path, env={}).stuck_handle_s == 1800
