import httpx
import pytest

from slackfix import OWNER_A, TEAM_A, base_config, clock, hooks, make_core, payload, world
from switchboard.slack.writes import Actor


async def submit(core):
    grant = core.config.grant("full")
    result = await core.gate.submit(grant, "private", "user", "post_message", {"channel": "CPRIV0001", "text": "private message"})
    return result["request_id"]


@pytest.mark.parametrize("status", ["rejected", "expired"])
async def test_approval_without_dm_persists_one_private_fallback(make_core, clock, status):
    config = base_config()
    config.pop("approvals")
    core = await make_core(config)
    notices = []
    cleared = []
    core.owner_notice = lambda *args: notices.append(args) or True
    core.owner_notice_clear = cleared.append
    rid = await submit(core)
    req = core.store.get_request(rid)
    assert req["status"] == "pending"
    assert req["notice"] == {"open": "fallback", "open_error": "Slack approver DM is unavailable"}
    assert cleared == []
    if status == "rejected":
        await core.gate.decide(rid, False, Actor("admin", "owner"))
    else:
        clock.t = req["expires_at"]
    await core.gate.sweep()
    req = core.store.get_request(rid)
    assert req["status"] == status and req["notice"]["close"] == "fallback"
    assert req["notice"]["cleared"] is True
    assert cleared == [f"slack:approval:{rid}:{phase}" for phase in ("open", "close", "response")]
    [(key, _, text)] = notices
    assert key == f"slack:approval:{rid}:open"
    assert rid in text and "private message" not in text


async def test_approval_retries_safe_failures_and_persists_card_update(make_core, world):
    core = await make_core()
    failures = ["open", "post", "close"]

    def open_dm(token, kwargs):
        if failures and failures[0] == "open":
            failures.pop(0)
            raise httpx.ReadTimeout("fixture DM lookup timeout")
        return {"ok": True, "channel": {"id": "DAPPROVER"}}

    def post(token, kwargs):
        if failures and failures[0] == "post":
            failures.pop(0)
            raise httpx.ConnectError("fixture could not connect")
        return {"ok": True, "channel": kwargs["channel"], "ts": "1700000001.010101"}

    def update(token, kwargs):
        if failures and failures[0] == "close":
            failures.pop(0)
            raise httpx.ReadTimeout("fixture card update timeout")
        return {"ok": True}

    world.canned.update(conversations_open=open_dm, chat_postMessage=post, chat_update=update)
    rid = await submit(core)
    assert core.store.get_request(rid)["notice"]["open"] == "sent"
    await core.gate.decide(rid, False, Actor("admin", "owner"))
    stored = core.store.get_request(rid)
    assert stored["notice"]["close"] == "sent" and not failures
    assert world.names("xoxb-a").count("conversations_open") == 2
    assert world.names("xoxb-a").count("chat_postMessage") == 2
    assert world.names("xoxb-a").count("chat_update") == 2


async def test_approval_close_failure_still_notifies_if_card_was_posted(make_core, world):
    core = await make_core()
    notices = []
    core.owner_notice = lambda *args: notices.append(args) or True
    world.canned["chat_update"] = lambda token, kwargs: {"ok": False, "error": "private provider detail"}
    rid = await submit(core)
    assert core.store.get_request(rid)["notice"]["open"] == "sent"
    await core.gate.decide(rid, False, Actor("admin", "owner"))
    assert core.store.get_request(rid)["notice"]["close"] == "fallback"
    assert world.names("xoxb-a").count("chat_update") == 1
    [(key, _, text)] = notices
    assert key == f"slack:approval:{rid}:close" and "is rejected" in text
    assert "private provider detail" not in text and "private message" not in text


async def test_approval_expiry_uses_open_fallback_if_owner_route_was_unavailable(make_core, world, clock):
    core = await make_core()
    notices = []

    def fail_once(*args):
        if not notices:
            notices.append(args)
            raise RuntimeError
        notices.append(args)
        return True

    core.owner_notice = fail_once
    world.canned["chat_postMessage"] = lambda token, kwargs: {"ok": False}
    rid = await submit(core)
    req = core.store.get_request(rid)
    assert req["notice"]["open"] == "failed"
    clock.t = req["expires_at"]
    await core.gate.sweep()
    await core.gate.sweep()
    assert core.store.get_request(rid)["notice"]["close"] == "fallback"
    assert [key for key, _, _ in notices] == [f"slack:approval:{rid}:open"] * 2
    assert "is expired" in notices[-1][2]
    assert "chat_update" not in world.names()


async def test_approval_ambiguous_post_falls_back_without_resend(make_core, world):
    core = await make_core()
    notices = {}
    core.owner_notice = lambda key, *args: notices.setdefault(key, args) is args

    def raise_timeout(token, kwargs):
        raise httpx.ReadTimeout("fixture write state unknown")

    world.canned["chat_postMessage"] = raise_timeout
    rid = await submit(core)
    assert core.store.get_request(rid)["notice"]["open"] == "fallback"
    assert world.names("xoxb-a").count("chat_postMessage") == 1
    core.store.set_request_notice(rid, {"open": "posting"})
    await core.gate.sweep()
    assert core.store.get_request(rid)["notice"]["open"] == "fallback"
    assert world.names("xoxb-a").count("chat_postMessage") == 1
    assert len(notices) == 1


async def test_approval_false_sdk_response_persists_fallback(make_core, world):
    core = await make_core()
    core.owner_notice = lambda *args: True
    world.canned["chat_postMessage"] = lambda token, kwargs: {"ok": False, "error": "private provider detail"}
    rid = await submit(core)
    req = core.store.get_request(rid)
    assert req["notice"] == {"open": "fallback", "open_error": "Slack rejected the notice"}
    assert world.names("xoxb-a").count("chat_postMessage") == 1


@pytest.mark.parametrize("status", [200, 302, 403, 503])
async def test_response_url_checks_status_and_falls_back_for_verified_request(make_core, hooks, caplog, status):
    core = await make_core()
    notices = []
    core.owner_notice = lambda *args: notices.append(args) or True
    rid = await submit(core)
    p = payload("a_block_actions_approve.json")["payload"]
    p["response_url"] = "https://hooks.slack.com/actions/fixture-private-token"
    p["actions"][0]["value"] = rid
    hooks.status = status
    caplog.set_level("DEBUG")
    assert await core._respond(p, "private decision detail") == (status == 200)
    if status == 200:
        assert not notices
    else:
        [notice] = notices
        assert rid in notice[2] and "private decision detail" not in notice[2]
    assert "fixture-private-token" not in caplog.text
    assert await core._respond({**p, "team": {"id": "TFOREIGN"}}, "private decision detail") == (status == 200)
    assert len(notices) == (0 if status == 200 else 1)


@pytest.mark.parametrize("close_fails", [False, True])
async def test_settled_approval_clears_notice_keys_and_late_click_does_not_reopen_them(make_core, hooks, world, close_fails):
    core = await make_core()
    history, active = [], set()

    def notify(key, subject, text):
        history.append(key)
        active.add(key)
        return True

    core.owner_notice = notify
    core.owner_notice_clear = active.discard
    if close_fails:
        world.canned["chat_update"] = lambda *_: {"ok": False}
    rid = await submit(core)
    key = f"slack:approval:{rid}"
    p = payload("a_block_actions_approve.json")["payload"]
    p["response_url"] = "https://hooks.slack.com/actions/fixture-private-token"
    p["actions"][0]["value"] = rid
    hooks.status = 503
    assert not await core._respond(p, "Approval feedback")
    assert active == {f"{key}:response"}

    await core.gate.decide(rid, False, Actor("admin", "owner"))
    notice = core.store.get_request(rid)["notice"]
    assert notice["close"] == ("fallback" if close_fails else "sent")
    assert notice["cleared"] is True
    assert active == set()
    assert not await core._respond(p, "Request already rejected")
    core.store.set_request_notice(rid, {})
    assert not await core._respond(p, "Legacy request already rejected")
    assert history == ([f"{key}:response", f"{key}:close"] if close_fails else [f"{key}:response"])
    assert active == set()


async def test_sweep_clears_legacy_settled_notice_after_storage_recovers(make_core):
    core = await make_core()
    rid = await submit(core)
    await core.gate.decide(rid, False, Actor("admin", "owner"))
    assert core.store.get_request(rid)["notice"]["close"] == "sent"
    cleared = []

    def clear(key):
        if not cleared:
            cleared.append(key)
            raise RuntimeError("fixture clear failure")
        cleared.append(key)

    core.owner_notice_clear = clear
    await core.gate.sweep()
    assert "cleared" not in core.store.get_request(rid)["notice"]
    await core.gate.sweep()
    assert core.store.get_request(rid)["notice"]["cleared"] is True
    await core.gate.sweep()
    key = f"slack:approval:{rid}"
    assert cleared == [f"{key}:open", f"{key}:open", f"{key}:close", f"{key}:response"]


async def test_tell_sender_checks_slack_result_without_notifying_for_untrusted_sender(make_core, world):
    core = await make_core()
    notices = []
    core.owner_notice = lambda *args: notices.append(args) or True
    push = {"id": f"{TEAM_A}:C1:1700000000.000100", "workspace": "a2a", "team": TEAM_A,
            "user": OWNER_A, "is_bot": False, "channel": "C1", "thread_ts": None, "ts": "1700000000.000100"}
    assert await core.tell_sender(push, "private sender detail")
    world.canned["chat_postEphemeral"] = lambda token, kwargs: {"ok": False}
    assert not await core.tell_sender(push, "private sender detail")
    assert not await core.tell_sender({**push, "user": "UFOREIGN"}, "private sender detail")
    assert not await core.tell_sender({**push, "team": "TFOREIGN"}, "private sender detail")
    assert not await core.tell_sender(push, "Noted.")
    [notice] = notices
    assert push["id"] in notice[2] and "private sender detail" not in notice[2]


@pytest.mark.parametrize("status", [204, 302, 503])
async def test_workspace_slash_response_checks_http_status_without_posting_to_other_urls(make_core, hooks, caplog, status):
    core = await make_core()
    url = "https://workspace-a.slack.com/commands/fixture-private-response"
    hooks.status = status
    caplog.set_level("DEBUG")
    assert await core._respond({"response_url": url}, "Slash reply", team_url="https://workspace-a.slack.com/") == (status == 204)
    assert not await core._respond({"response_url": url}, "Wrong workspace", team_url="https://workspace-b.slack.com/")
    assert not await core._respond({"response_url": url.replace("/commands/", "/other/")}, "Wrong path",
                                   team_url="https://workspace-a.slack.com/")
    assert hooks.bodies() == [{"response_type": "ephemeral", "replace_original": False, "text": "Slash reply"}]
    assert "fixture-private-response" not in caplog.text


async def test_sender_reply_omits_missing_thread_timestamp(make_core, world):
    core = await make_core()
    push = {"id": "slash-fixture", "workspace": "a2a", "team": TEAM_A, "user": OWNER_A, "is_bot": False,
            "channel": "C1", "thread_ts": None, "ts": ""}
    assert await core.tell_sender(push, "Slash reply")
    [post] = [kwargs for _, method, kwargs in world.calls if method == "chat_postEphemeral"]
    assert post == {"channel": "C1", "user": OWNER_A, "text": "Slash reply"}
