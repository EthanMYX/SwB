import asyncio
import json
from functools import partial
from unittest.mock import AsyncMock

import httpx
import pytest

from conftest import Clock
from switchboard.blocks.discord.rest import DiscordHTTPError
from switchboard.blocks.wechat import TEXT_ONLY_HINT, Session, WeChatAPI, WeChatError
from switchboard.blocks import wechat as wechat_module
from switchboard.chat_routing import CHANNEL_NOTICE_TTL_S, TRANSPORT_FAILURE_S, problem_key, prune_channel_notices
from test_discord import APP, BOT as DISCORD_BOT, CHANNEL, DM, GUILD, GUILD_2, USER, Socket, Sockets, message as discord_message, ready
from test_discord import discord as _discord
from test_telegram import BOT, BOT_NAME, OWNER_ID, STRANGER, UNKNOWN, until, update
from test_telegram import run as _telegram
from test_wechat import ACCOUNT, BOT as WECHAT_BOT, ORIGIN, STATUS, TOKEN, message as wechat_message, state, writes
from test_wechat import run as _wechat

discord = _discord
telegram = _telegram
wechat = _wechat


def bind_wechat(client, block, claw):
    assert client.post(f"{STATUS}/login", headers=writes(client), json={}).status_code == 200
    claw.deliver(client, claw.qr, claw.confirmed())
    state(client, block, "confirmed")


def test_wechat_mixed_input_replies_once_and_contexts_survive_restart(wechat, monkeypatch):
    monkeypatch.setattr(wechat_module, "MAX_REPLY_CONTEXTS", 2)
    with wechat() as (core, client, block, claw):
        bind_wechat(client, block, claw)
        mixed = wechat_message(2, item_list=[
            {"type": 1, "text_item": {"text": "first line"}},
            {"type": 2, "image_item": {"secret": "attachment bytes"}},
            {"type": 1, "text_item": {"text": "second line"}},
        ])
        foreign = wechat_message(90, owner="foreign", item_list=mixed["item_list"])
        malformed = wechat_message(91, item_list=[{"type": "2"}, {"type": 1, "text_item": {"text": 42}}])
        claw.deliver(client, claw.updates, {"msgs": [foreign, malformed, wechat_message(1), mixed, mixed, wechat_message(3)],
                                           "get_updates_buf": "restart-cursor"})
        client.portal.call(until, lambda: len(claw.calls["getupdates"]) >= 2)
        [hint] = claw.calls["sendmessage"]
        assert hint[1]["msg"]["context_token"] == "fake-context-2"
        assert hint[1]["msg"]["item_list"] == [{"type": 1, "text_item": {"text": TEXT_ONLY_HINT}}]
        assert hint[1]["msg"]["to_user_id"] == ACCOUNT
        rows = [json.loads(row["data"]) for row in core.store.q("SELECT data FROM inbox WHERE kind = 'wechat_event' ORDER BY id")]
        assert [row["raw_text"] for row in rows] == ["hello 1", "first line\nsecond line", "hello 3"]
        assert "attachment bytes" not in json.dumps(rows)
        assert "fake-context" not in json.dumps(rows)
        sealed = core.store.q("SELECT sealed FROM block_secrets WHERE name LIKE 'reply-context:%'")
        assert len(sealed) == 2 and all("fake-context" not in row["sealed"] for row in sealed)
        assert not block.can_reply_to("owner", ACCOUNT, f"{WECHAT_BOT}/1")

    with wechat() as (core, client, block, claw):
        assert block.can_reply_to("owner", ACCOUNT, f"{WECHAT_BOT}/2")
        assert not block.can_reply_to("owner", "another-owner", f"{WECHAT_BOT}/2")
        client.portal.call(partial(block.post, "owner", ACCOUNT, "after restart", root=f"{WECHAT_BOT}/2"))
        [post] = claw.calls["sendmessage"]
        assert post[1]["msg"]["context_token"] == "fake-context-2"
        core.store.x("UPDATE wechat_reply_contexts SET expires_at = 0 WHERE root = ?", (f"{WECHAT_BOT}/2",))
        assert not block.can_reply_to("owner", ACCOUNT, f"{WECHAT_BOT}/2")
        assert block.can_reply_to("owner", ACCOUNT, f"{WECHAT_BOT}/3")


@pytest.mark.parametrize("status, attempts", [(429, 2), (500, 1)])
async def test_wechat_only_retries_definite_rejection_with_the_same_client_id(status, attempts):
    ids = []

    def respond(request):
        ids.append(json.loads(request.content)["msg"]["client_id"])
        return httpx.Response(status if len(ids) == 1 else 200, json={"ret": 0})

    api = WeChatAPI(httpx.MockTransport(respond))
    bound = Session(TOKEN, WECHAT_BOT, ACCOUNT, ORIGIN)
    try:
        if attempts == 1:
            with pytest.raises(WeChatError):
                await api.send(bound, "example-context", "reply")
        else:
            assert await api.send(bound, "example-context", "reply") == ids[0]
    finally:
        await api.aclose()
    assert len(ids) == attempts and len(set(ids)) == 1


def test_telegram_unplaced_hint_is_private_and_requires_verified_addressing(telegram, monkeypatch):
    with telegram(connect=False) as (core, client, block, bot, _):
        monkeypatch.setattr(block, "ingest", AsyncMock())
        def receive(i, **kwargs):
            raw = update(i, **kwargs)["message"]
            client.portal.call(block._receive, raw, BOT, BOT_NAME)

        receive(1, chat=UNKNOWN, text="ordinary chatter")
        receive(2, chat=UNKNOWN, user=STRANGER, mention=True, text="outside request")
        receive(3, chat=UNKNOWN, mention=True, forward_origin={"type": "user"})
        receive(4, chat=UNKNOWN, user=BOT, mention=True)
        assert not bot.calls["sendMessage"] and not core.owner_notices()

        receive(5, chat=UNKNOWN, mention=True, text="private payload")
        receive(6, chat=UNKNOWN, mention=True)
        [sent] = bot.calls["sendMessage"]
        assert sent["chat_id"] == OWNER_ID and "private payload" not in sent["text"]
        key = problem_key(block.name, str(UNKNOWN), "placement")
        assert [notice["key"] for notice in core.owner_notices()] == [key]
        receive(7, chat=UNKNOWN - 1, reply_to_message={"message_id": 12, "from": {"id": BOT}})
        assert [post["chat_id"] for post in bot.calls["sendMessage"]] == [OWNER_ID, OWNER_ID]
        block._groups[UNKNOWN] = "group"
        receive(8, chat=UNKNOWN, mention=True)
        assert key not in {notice["key"] for notice in core.owner_notices()}
        block.ingest.assert_awaited_once()

        block.dm_space = None
        receive(9, chat=STRANGER, kind="private", user=STRANGER)
        assert len(bot.calls["sendMessage"]) == 2
        receive(10, chat=OWNER_ID, kind="private")
        assert len(bot.calls["sendMessage"]) == 3 and bot.calls["sendMessage"][-1]["chat_id"] == OWNER_ID


def test_discord_unplaced_and_missing_parent_hints_are_dm_only(discord, monkeypatch):
    with discord() as (core, client, block, api):
        monkeypatch.setattr(block, "ingest", AsyncMock())
        client.portal.call(block.dispatch, "READY", ready())

        def receive(i, **kwargs):
            return client.portal.call(block.dispatch, "MESSAGE_CREATE", discord_message(id=str(i), **kwargs))

        receive(101, guild_id=GUILD_2, content="ordinary chatter")
        receive(102, guild_id=GUILD_2, author={"id": "99"}, content=f"<@{DISCORD_BOT}> other sender")
        assert not api.posts and not core.owner_notices()

        receive(103, guild_id=GUILD_2, content=f"<@{DISCORD_BOT}> private payload")
        receive(104, guild_id=GUILD_2)
        api.channels["88"] = {"id": "88", "type": 11, "guild_id": GUILD}
        receive(105, channel_id="88", content="ordinary thread chatter")
        receive(106, channel_id="88")
        receive(107, channel_id="88")
        assert len(api.posts) == 2
        assert all(path == f"/channels/{DM}/messages" and "private payload" not in data["content"]
                   for path, data, _ in api.posts)
        assert {row["key"] for row in core.owner_notices()} == {
            problem_key(block.name, GUILD_2, "placement"),
            problem_key(block.name, "home", "channel_location"),
        }

        client.portal.call(block.dispatch, "THREAD_UPDATE", {**api.channels["88"], "parent_id": "77"})
        receive(108, channel_id="88")
        assert len(api.posts) == 2
        client.portal.call(block.dispatch, "THREAD_UPDATE", {**api.channels["88"], "parent_id": CHANNEL})
        receive(109, channel_id="88")
        [placement] = core.owner_notices()
        assert placement["key"] == problem_key(block.name, GUILD_2, "placement")
        block.ingest.assert_awaited_once()
        core.clock.t += CHANNEL_NOTICE_TTL_S
        prune_channel_notices(core)
        assert placement["subject"] not in core.status()["problems"]


def test_discord_owner_lookup_retries_and_rejects_results_from_replaced_tokens(discord, monkeypatch):
    with discord() as (_, client, block, _):
        attempts = []

        async def request(method, path):
            attempts.append((method, path))
            if len(attempts) == 1:
                raise DiscordHTTPError(503)
            return {"id": APP, "owner": {"id": USER}}

        monkeypatch.setattr(block, "request", request)
        client.portal.call(block._load_owner)
        assert len(attempts) == 2 and block.app_owner_ids == {USER}
        assert block.status()["owner_lookup_health"]["last_success"] is not None
        assert block.status()["owner_lookup_health"]["error_since"] is None

        block.app_owner_ids = frozenset()
        token = [block.token()]
        monkeypatch.setattr(block, "token", lambda: token[0])

        async def rotated_request(method, path):
            token[0] = "replacement"
            return {"id": APP, "owner": {"id": USER}}

        monkeypatch.setattr(block, "request", rotated_request)
        client.portal.call(block._load_owner)
        assert not block.app_owner_ids


def test_wechat_poll_is_quiet_when_idle_and_notices_a_sustained_failure(wechat, monkeypatch):
    with wechat() as (core, client, block, claw):
        clock = Clock()
        monkeypatch.setattr(core, "clock", clock)
        bind_wechat(client, block, claw)

        async def drive():
            async with asyncio.timeout(10):
                claw.updates.put_nowait(httpx.ReadTimeout("idle"))
                await until(lambda: len(claw.calls["getupdates"]) >= 2)
                assert block.status()["setup"]["transport_health"] == {
                    "last_success": None, "error_since": None, "degraded": False,
                }
                claw.updates.put_nowait(httpx.ConnectTimeout("offline"))
                await until(lambda: block._poll_health.error_since is not None)
                assert not core.owner_notices()
                clock.t += TRANSPORT_FAILURE_S
                claw.updates.put_nowait(httpx.Response(502))
                await until(lambda: block._poll_health.degraded)
                assert [row["key"] for row in core.owner_notices()] == [problem_key(block.name, "owner", "poll")]
                claw.updates.put_nowait({"msgs": []})
                while block._poll_health.degraded:
                    await asyncio.sleep(0.01)
                assert block.setup()["transport_health"] == {"last_success": clock(), "error_since": None, "degraded": False}
                assert not core.owner_notices()

        client.portal.call(drive)


def test_telegram_poll_reports_sustained_failure_and_clears_on_success(telegram):
    with telegram() as (core, client, block, bot, _):
        async def drive():
            await bot.deliver()
            before = block.status()["transport_health"]["last_success"]
            assert before == core.clock()
            bot.updates.put_nowait(httpx.Response(502))
            await until(lambda: block._poll_health.error_since is not None)
            assert not core.owner_notices()
            core.clock.t += TRANSPORT_FAILURE_S
            bot.updates.put_nowait(httpx.Response(502))
            await until(lambda: block._poll_health.degraded)
            assert [row["key"] for row in core.owner_notices()] == [problem_key(block.name, "connection", "poll")]
            bot.updates.put_nowait([])
            await until(lambda: not block._poll_health.degraded)
            assert block.status()["transport_health"] == {"last_success": core.clock(), "error_since": None, "degraded": False}
            assert not core.owner_notices()

        client.portal.call(drive)


def test_discord_gateway_reports_sustained_disconnect_and_clears_on_resume(discord):
    first, second, third = Socket(), Socket(), Socket()
    with discord(sockets=Sockets(first, second, third)) as (core, client, block, _):
        async def drive():
            async with asyncio.timeout(8):
                assert (await first.outgoing.get())["op"] == 2
                first.feed(0, ready(), t="READY", s=1)
                await until(lambda: block.status()["transport_health"]["last_success"] is not None)
                first.disconnect(1006)
                assert (await second.outgoing.get())["op"] == 6
                assert block.status()["transport_health"]["error_since"] == core.clock()
                assert not core.owner_notices()
                core.clock.t += TRANSPORT_FAILURE_S
                second.disconnect(1006)
                assert (await third.outgoing.get())["op"] == 6
                assert [row["key"] for row in core.owner_notices()] == [problem_key(block.name, "connection", "gateway")]
                third.feed(0, {}, t="RESUMED", s=2)
                await until(lambda: block.connected())
                assert block.status()["transport_health"] == {"last_success": core.clock(), "error_since": None, "degraded": False}
                assert not core.owner_notices()

        client.portal.call(drive)


def test_discord_gateway_retries_a_claimed_message_after_failed_processing(discord, monkeypatch):
    socket = Socket()
    with discord(sockets=Sockets(socket)) as (core, client, block, _):
        record = block.record_message
        attempts = []

        def fail_once(msg):
            attempts.append(msg.message)
            if len(attempts) == 1:
                raise RuntimeError("temporary intake failure")
            record(msg)

        monkeypatch.setattr(block, "record_message", fail_once)

        async def drive():
            assert (await socket.outgoing.get())["op"] == 2
            socket.feed(0, ready(), t="READY", s=1)
            event = discord_message(content=f"<@{DISCORD_BOT}> claude Route this once")
            socket.feed(0, event, t="MESSAGE_CREATE", s=2)
            socket.feed(0, event, t="MESSAGE_CREATE", s=3)
            socket.feed(0, {**event, "id": "123456"}, t="MESSAGE_CREATE", s=4)
            await until(lambda: len(attempts) >= 3)
            assert attempts == [event["id"], event["id"], "123456"]
            assert len([item for item in core.inbox.read(owner="claude", advance=False)["items"]
                        if item.get("from", {}).get("message") == event["id"]]) == 1

        client.portal.call(drive)
