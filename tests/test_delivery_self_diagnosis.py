import json
import re
from types import SimpleNamespace

import pytest

from conftest import Clock, principal
from switchboard.blocks.mcp.events import SCHEMA as EVENTS_SCHEMA
from switchboard.config import Config
from switchboard.core import CoreError
from switchboard.delivery_health import backfill_event_receipts, push_receipts, reader_paths, stuck_handles
from switchboard.inbox import Inbox
from switchboard.store import Store
from test_project_routines import wake_core  # noqa: F401

NEGATION = re.compile(r"\b(no|not|never|without|cannot|can't|doesn't|don't|isn't|nothing|none|nobody)\b", re.I)


def notice_text(core, handle):
    row = (core.store.one("SELECT data FROM inbox WHERE handle = ?", (handle,))
           or core.store.one("SELECT data FROM owner_delivery_pending WHERE handle = ?", (handle,)))
    return json.loads(row["data"])["text"]


async def test_reply_to_a_system_notice_is_refused_with_steps(wake_core):  # noqa: F811
    core, clock, _ = wake_core
    await core.agent_send(principal("capy"), to="second", text="private body")
    clock.t += core.cfg.stuck_handle_s
    core.maintain_delivery_notices()
    [notice] = core.agent_notices()
    with pytest.raises(CoreError, match="system notice. Do the steps in the notice"):
        await core.agent_send(principal("second"), to="switchboard", text="Done", in_reply_to=notice["handle"], _reply=True)
    assert not core.inbox.handles(owner="switchboard")


async def test_send_only_key_is_refused_clearly(wake_core):  # noqa: F811
    core, _, _ = wake_core
    core.cfg.key_tools["second"] = ("send",)
    assert reader_paths(core, "second") == []
    with pytest.raises(CoreError, match="second can only send messages"):
        await core.agent_send(principal("capy"), to="second", text="Reply")
    assert not core.inbox.handles(owner="second")


async def test_legacy_mail_to_send_only_keys_and_system_sender_reports_once(wake_core):  # noqa: F811
    core, clock, _ = wake_core
    core.cfg.key_tools["second"] = ("send",)
    for agent in ("second", "switchboard"):
        handle = core.inbox.open_handle(owner=agent, destination="mailbox", ref="claude", project=None, title=None, meta={},
                                        status="delivered", target=f"agent:{agent}")
        await core.inbox.add(handle, "message", {"text": "private body"})
    clock.t += core.cfg.stuck_handle_s
    assert [row["agent"] for row in stuck_handles(core)] == ["second"]
    core.maintain_delivery_notices()
    [owner] = core.owner_notices()
    text = notice_text(core, owner["handle"])
    assert owner["key"] == "stuck:second" and "second can only send messages." in text
    assert "add inbox to auth.key_tools for second" in text and not NEGATION.search(text)


async def test_agent_without_connection_keeps_the_message_and_tells_sender_and_owner(wake_core):  # noqa: F811
    core, clock, _ = wake_core
    assert reader_paths(core, "codex") == []
    out = await core.agent_send(principal("capy"), to="codex", text="private body")
    assert out["delivered"] and out["waiting_for_connection"]
    assert "codex has zero connections" in out["note"] and "delivers it when codex connects" in out["note"]
    clock.t += core.cfg.stuck_handle_s
    core.maintain_delivery_notices()
    [owner] = core.owner_notices()
    [agent] = core.agent_notices()
    assert owner["key"] == agent["key"] == "stuck:codex"
    owner_text = notice_text(core, owner["handle"])
    assert "Connect codex to SwB at https://switchboard.example.test" in owner_text
    assert out["handle"] in owner_text and "private body" not in owner_text
    core.inbox.read(owner="codex", reader="codex")
    core.maintain_delivery_notices()
    assert not core.owner_notices() and not core.agent_notices()
    assert not stuck_handles(core)


async def test_stuck_notice_goes_to_the_agent_first_then_escalates(wake_core):  # noqa: F811
    core, clock, _ = wake_core
    out = await core.agent_send(principal("capy"), to="second", text="private body")
    clock.t += core.cfg.stuck_handle_s
    for _ in range(2):
        core.maintain_delivery_notices()
    [notice] = core.agent_notices()
    assert notice["agent"] == "second" and not core.owner_notices()
    record = core.inbox.handle(notice["handle"])
    assert record["owner"] == "second" and record["ref"] == "switchboard" and record["meta"]["notice"] == "stuck:second"
    text = notice_text(core, notice["handle"])
    assert f"Handle: {out['handle']}." in text and "Agent: second." in text
    assert f"Call message_trace with conversation {out['handle']}" in text and "Call inbox" in text
    assert "private body" not in text and not NEGATION.search(text)
    assert all(row["handle"] != notice["handle"] for row in stuck_handles(core))
    clock.t += core.cfg.stuck_handle_s - 1
    core.maintain_delivery_notices()
    assert not core.owner_notices()
    clock.t += 1
    core.maintain_delivery_notices()
    [owner] = core.owner_notices()
    owner_text = notice_text(core, owner["handle"])
    assert "SwB told second about the problem" in owner_text and not NEGATION.search(owner_text)
    core.inbox.read(owner="second", reader="second")
    core.maintain_delivery_notices()
    assert not core.owner_notices() and not core.agent_notices()


async def test_wake_failure_notice_reaches_the_agent_connector_and_spares_the_failed_routine(wake_core):  # noqa: F811
    core, clock, anthropic = wake_core
    handle = (await core.agent_send(principal("capy"), to="claude", text="private body", _wake=False))["handle"]
    core.inbox.update_handle(handle, state={"routine_wake": "failed", "routine_wake_reason": "provider_error",
                                            "routine_wake_target": "claude-routine:routine:claude", "routine_wake_at": clock.t})
    core._wake_failure_notice(core.inbox.handle(handle), "provider_error")
    [notice] = core.agent_notices()
    assert notice["key"] == "routine-wake:claude" and not core.owner_notices()
    [item] = [i for i in core.inbox.read(owner="claude", reader="claude", advance=False)["items"] if i["handle"] == notice["handle"]]
    assert item["from"]["kind"] == "system" and item["trust"] == "system"
    assert not anthropic.fired and "routine_wake" not in core.inbox.handle(notice["handle"])["state"]
    text = notice_text(core, notice["handle"])
    assert "Routine: claude-routine:routine:claude." in text and "Last wake attempt:" in text and "provider_error" in text
    assert "Call routine_list" in text and "routine_add" in text and not NEGATION.search(text)
    core._wake_failure_notice(core.inbox.handle(handle), "provider_error")
    assert len(core.agent_notices()) == 1
    clock.t += core.cfg.stuck_handle_s
    core.maintain_delivery_notices()
    assert [n["key"] for n in core.owner_notices()] == ["routine-wake:claude"]


@pytest.fixture
def health():
    clock = Clock()
    store = Store(":memory:", clock=clock)
    store.db.executescript(EVENTS_SCHEMA)
    yield SimpleNamespace(cfg=Config(), clock=clock, store=store, inbox=Inbox(store))
    store.close()


async def subscription(core, *, created_at, last_delivery_at, status="200"):
    core.store.x("""INSERT INTO mcp_event_subscriptions (id, source, kind, client_id, trust, mailbox, name, arguments, url, secret,
        refresh_before, created_at, updated_at, verified_at, last_status, last_delivery_at)
        VALUES ('sub', 'chatgpt', 'oauth', 'client', 'owner', 'chatgpt', 'switchboard.message.created', '{}', 'https://cb.test', x'00',
        ?, ?, ?, ?, ?, ?)""", (core.clock() + 3600, created_at, created_at, created_at, status, last_delivery_at))


async def message(core, agent="chatgpt"):
    handle = core.inbox.open_handle(owner=agent, destination="mailbox", ref="capy", project=None, title=None, meta={},
                                    status="delivered", target=f"agent:{agent}")
    return handle, await core.inbox.add(handle, "message", {"text": "private fixture"})


async def test_backfill_credits_event_pushes_from_before_receipts_once(health):
    early, _ = await message(health)
    health.clock.t += 10
    await subscription(health, created_at=health.clock.t - 1, last_delivery_at=health.clock.t + 50)
    pushed, _ = await message(health)
    other, _ = await message(health, agent="codex")
    health.clock.t += 100
    later, _ = await message(health)
    health.clock.t += health.cfg.stuck_handle_s
    assert backfill_event_receipts(health) == 1
    assert [r["transport"] for r in push_receipts(health, pushed)] == ["mcp_events"]
    assert {r["handle"] for r in stuck_handles(health)} == {early, other, later}
    health.clock.t += 1
    health.store.x("UPDATE mcp_event_subscriptions SET last_delivery_at = ?", (health.clock.t,))
    assert backfill_event_receipts(health) == 0
    assert not push_receipts(health, later)


async def test_backfill_skips_subscriptions_with_failed_or_queued_events(health):
    await subscription(health, created_at=health.clock.t - 1, last_delivery_at=health.clock.t + 50)
    health.store.x("INSERT INTO mcp_event_dead_letters VALUES ('e1', 'sub', x'00', 3, ?, 'http_500')", (health.clock.t,))
    handle, _ = await message(health)
    assert backfill_event_receipts(health) == 0
    assert not push_receipts(health, handle)
