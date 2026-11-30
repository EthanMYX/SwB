import asyncio
import json
from collections import deque
from unittest.mock import AsyncMock

import httpx
import pytest
import yaml
from starlette.testclient import TestClient

from conftest import PUBLIC, STATIC_KEY
from switchboard.app import create_app
from switchboard.blocks import BlockError
from switchboard.blocks.matrix import MatrixBlock, homeserver_url
from switchboard.chat import Incoming
from switchboard.core import Switchboard

BOT, OWNER, GUEST = "@swb:example.test", "@owner:example.test", "@guest:example.test"
TOKEN = "fake_matrix_token"
HOME = "https://example.test"
DM, GROUP, IGNORED = "!dm:example.test", "!group:example.test", "!ignored:example.test"
NOTICE_ROOM = "!notice:example.test"
BASE = "/_matrix/client/v3/"
NO_STATE = httpx.Response(404, json={"errcode": "M_NOT_FOUND"})


def msg(id_, body="hello", sender=OWNER, **extra):
    return {"type": "m.room.message", "event_id": id_, "sender": sender,
            "content": {"msgtype": "m.text", "body": body, **extra}}


def event_list(*items):
    return {"events": items}


def joined(*messages, state=()):
    return {"timeline": event_list(*messages), "state": event_list(*state)}


def invited(sender, *, direct=False, invitee=BOT):
    return {"invite_state": event_list(
        {"type": "m.room.member", "state_key": invitee, "sender": sender,
         "content": {"membership": "invite", "is_direct": direct}},
    )}


class FakeHomeserver:
    def __init__(self, *syncs):
        self.syncs = deque(syncs)
        self.calls = []
        self.members = {
            DM: {BOT: {"display_name": "Matrix Bot"}, OWNER: {"display_name": "Owner"}},
            GROUP: {BOT: {"display_name": "Matrix Bot"}, OWNER: {}, GUEST: {}},
            NOTICE_ROOM: {BOT: {}},
        }
        self.failed_sends = deque()
        self.whoami_status = 200
        self.acks = 0

    async def handler(self, request):
        assert request.headers["Authorization"] == f"Bearer {TOKEN}"
        assert request.url.host == "example.test"
        path = request.url.path.removeprefix(BASE)
        args = json.loads(request.content) if request.content else dict(request.url.params)
        self.calls.append((request.method, path, args))
        if path == "account/whoami":
            if self.whoami_status != 200:
                return httpx.Response(self.whoami_status, json={"error": f"Rejected {TOKEN}"})
            return httpx.Response(200, json={"user_id": BOT})
        if path == "sync":
            assert request.extensions["timeout"]["read"] > 30
            if self.syncs:
                return httpx.Response(200, json=self.syncs.popleft())
            await asyncio.Future()
        if path.startswith("join/"):
            return httpx.Response(200, json={"room_id": path.removeprefix("join/")})
        if path.endswith("/joined_members"):
            return httpx.Response(200, json={"joined": self.members[path.removeprefix("rooms/").removesuffix("/joined_members")]})
        if path.endswith("/state/m.room.encryption"):
            return NO_STATE
        if path == "createRoom":
            return httpx.Response(200, json={"room_id": NOTICE_ROOM})
        if "/typing/" in path:
            return httpx.Response(200, json={})
        if "/send/" in path:
            assert request.method == "PUT"
            if self.failed_sends:
                return self.failed_sends.popleft()
            self.acks += 1
            return httpx.Response(200, json={"event_id": f"$out{self.acks}"})
        raise AssertionError(path)

    def requests(self, prefix):
        return [(verb, path, args) for verb, path, args in self.calls if path.startswith(prefix)]


@pytest.fixture
def make_block(tmp_path):
    def make(server, **overrides):
        path = tmp_path / "switchboard.yaml"
        path.write_text(yaml.safe_dump({
            "version": 2, "public_url": PUBLIC,
            "blocks": {"matrix": {"use": "matrix", "homeserver": HOME, "default_target": "agent:claude",
                                  "spaces": {"home": {"owner_ids": [OWNER], "known": {GUEST: "Guest"}}}, **overrides}},
        }))
        core = Switchboard(path, tmp_path / "data", env={"MATRIX_BOT_TOKEN": TOKEN, "SWB_KEY_CLAUDE": STATIC_KEY},
                           block_options={"matrix": {"transport": httpx.MockTransport(server.handler)}})
        return core.blocks["matrix"]
    return make


async def until(predicate):
    async with asyncio.timeout(3):
        while not predicate():
            await asyncio.sleep(0.002)


@pytest.mark.parametrize("bad", [None, "", "matrix.example.org", "https://", "http://matrix.example.org",
                                 "http://localhost.example.org", "http://127.1", "https://user@example.org",
                                 "https://user:@example.org", "https://example.org/#", "https://example.org?",
                                 "https://example.org\\@local", "https://example.org:invalid", " https://example.org"])
def test_homeserver_rejects_insecure_or_ambiguous_urls(bad):
    with pytest.raises(BlockError, match="HTTPS"):
        homeserver_url(bad)


def test_homeserver_and_capabilities(make_block):
    block = make_block(FakeHomeserver(), homeserver=HOME + ":8448/proxy/", spaces={})
    assert block.homeserver == HOME + ":8448/proxy"
    assert block.manifest.network == ("example.test",)
    assert block.spaces["default"].default_target == "agent:claude"
    assert homeserver_url("http://localhost:8008/") == "http://localhost:8008"
    assert homeserver_url("http://[::1]:8008") == "http://[::1]:8008"
    assert MatrixBlock.caps.max_text == 16000
    assert MatrixBlock.caps.typing and MatrixBlock.caps.threads and MatrixBlock.caps.edit
    assert not MatrixBlock.caps.direct_only


def test_whoami_invites_and_persistent_sync_cursor(make_block):
    server = FakeHomeserver(
        {"next_batch": "initial", "rooms": {"join": {GROUP: joined(msg("$history"))},
                                           "invite": {DM: invited(OWNER, direct=True), IGNORED: invited(GUEST)}}},
        {"next_batch": "second", "rooms": {"join": {DM: joined(msg("$new"), msg("$ours", sender=BOT))}}},
    )
    block = make_block(server)
    block.ingest = AsyncMock()
    with TestClient(create_app(block.core), base_url=PUBLIC) as client:
        client.portal.call(lambda: until(lambda: block._get("since") == "second"))
        assert block.connected() and block.bot_user_id == BOT
        [event] = [call.args[0] for call in block.ingest.await_args_list]
        assert (event.channel, event.message, event.user, event.dm) == (DM, "$new", OWNER, True)
    assert server.requests("join/") == [("POST", f"join/{DM}", {})]
    first, second, *_ = server.requests("sync")
    assert first[2]["timeout"] == "0" and "since" not in first[2]
    assert json.loads(first[2]["filter"])["room"]["timeline"]["limit"] == 0
    assert second[2]["timeout"] == "30000" and second[2]["since"] == "initial"
    assert json.loads(second[2]["filter"])["room"]["timeline"]["limit"] == 50

    server = FakeHomeserver({"next_batch": "third", "rooms": {"join": {DM: joined(msg("$resumed"))}}})
    restarted = make_block(server)
    restarted.ingest = AsyncMock()
    with TestClient(create_app(restarted.core), base_url=PUBLIC) as client:
        client.portal.call(lambda: until(lambda: restarted._get("since") == "third"))
        resumed = restarted.ingest.await_args.args[0]
        assert resumed.dm and resumed.message == "$resumed"
    assert server.requests("sync")[0][2]["since"] == "second"


@pytest.mark.asyncio
async def test_dm_mentions_threads_and_replies(make_block):
    server = FakeHomeserver({
        "next_batch": "after", "account_data": event_list({"type": "m.direct", "content": {OWNER: [IGNORED]}}),
        "rooms": {"join": {
            DM: joined(msg("$two", sender=GUEST)),
            IGNORED: joined(msg("$direct")),
            GROUP: joined(
                msg("$mention", "Hello team", **{"m.mentions": {"user_ids": [BOT]}}),
                msg("$name", "Matrix Bot, handle this"),
                msg("$id", f" {BOT}: handle this"),
                msg("$prefix", "Matrix Botany"),
                msg("$quote", f"> <{GUEST}> Old text\n\nNew text",
                    **{"m.relates_to": {"m.thread": {}, "rel_type": "m.thread", "event_id": "$root",
                                        "m.in_reply_to": {"event_id": "$prior"}}}),
                msg("$fallback", **{"m.relates_to": {"rel_type": "m.thread", "event_id": "$root", "is_falling_back": True,
                                                    "m.in_reply_to": {"event_id": "$prior"}}}),
                msg("$edit", **{"m.relates_to": {"rel_type": "m.replace", "event_id": "$mention"}}),
                msg("$notice", msgtype="m.notice"),
                msg("$bad", **{"m.mentions": 12, "m.relates_to": "wrong"}),
            ),
        }},
    })
    server.members[DM] = {BOT: {}, GUEST: {}}
    server.members[IGNORED] = server.members[GROUP]
    block = make_block(server)
    block.bot_user_id = BOT
    block.ingest = AsyncMock()
    block._save("since", "before")
    try:
        await block._sync(TOKEN)
    finally:
        await block._api.aclose()
    incoming = {call.args[0].message: call.args[0] for call in block.ingest.await_args_list}
    assert incoming["$two"].dm and incoming["$direct"].dm
    assert not incoming["$mention"].dm
    assert incoming["$mention"].mention and incoming["$mention"].text == "Hello team"
    assert incoming["$name"].mention and incoming["$name"].text == "handle this"
    assert incoming["$id"].mention and incoming["$id"].text == "handle this"
    assert not incoming["$prefix"].mention
    assert incoming["$quote"].thread == "$root" and incoming["$quote"].reply_to == "$prior"
    assert incoming["$quote"].text == "New text"
    assert incoming["$fallback"].thread == "$root" and incoming["$fallback"].reply_to is None
    assert incoming["$bad"].reply_to is None and not incoming["$bad"].mention
    assert "$edit" not in incoming and "$notice" not in incoming


@pytest.mark.asyncio
async def test_explicit_room_lists_restrict_invites_and_lapsed_bindings(make_block):
    server = FakeHomeserver({"next_batch": "initial", "rooms": {"invite": {DM: invited(OWNER), IGNORED: invited(OWNER)}}})
    block = make_block(server, spaces={"home": {"owner_ids": [OWNER], "rooms": [DM]}})
    block.bot_user_id = BOT
    block._save_room(IGNORED, space="home", inviter=OWNER, direct=True)
    try:
        await block._sync(TOKEN)
    finally:
        await block._api.aclose()
    assert server.requests("join/") == [("POST", f"join/{DM}", {})]
    assert block.space_for(IGNORED) is None


@pytest.mark.asyncio
async def test_thread_participation_uses_chat_core(make_block):
    server = FakeHomeserver({"next_batch": "after", "rooms": {"join": {GROUP: joined(
        msg("$followup", **{"m.relates_to": {"rel_type": "m.thread", "event_id": "$ours"}}),
        msg("$first_in_thread", **{"m.relates_to": {"rel_type": "m.thread", "event_id": "$bot_post"}}),
        msg("$unaddressed", **{"m.relates_to": {"rel_type": "m.thread", "event_id": "$theirs"}}),
    )}}})
    block = make_block(server)
    block.bot_user_id = BOT
    block._save("since", "before")
    assert not block.core.store.q("SELECT * FROM chat_events")
    block.core.store.x("INSERT INTO chat_threads(block,space,channel,root,target,at) VALUES (?,?,?,?,?,?)",
                       (block.name, "home", GROUP, "$ours", "agent:claude", block.core.clock()))
    block.core.store.x("INSERT INTO chat_sent(block,space,channel,message,root,at) VALUES (?,?,?,?,?,?)",
                       (block.name, "home", GROUP, "$bot_post", "$bot_post", block.core.clock()))
    try:
        await block._sync(TOKEN)
    finally:
        await block._api.aclose()
    assert {row["message"] for row in block.core.store.q("SELECT message FROM chat_events")} == {"$followup", "$first_in_thread"}


@pytest.mark.asyncio
async def test_encryption_notice_is_private_and_survives_restart(make_block):
    state = {"type": "m.room.encryption", "state_key": "", "content": {"algorithm": "m.megolm.v1.aes-sha2"}}
    ciphertext = {"type": "m.room.encrypted", "event_id": "$encrypted", "sender": OWNER}
    server = FakeHomeserver({"next_batch": "first", "rooms": {"join": {DM: joined(msg("$plaintext"), state=[state])}}})
    block = make_block(server)
    block.bot_user_id = BOT
    block.ingest = AsyncMock()
    try:
        await block._sync(TOKEN)
        with pytest.raises(BlockError, match="encryption off"):
            await block.post("home", DM, "private reply")
    finally:
        await block._api.aclose()
    block.ingest.assert_not_awaited()
    assert server.requests("createRoom") == [("POST", "createRoom", {"preset": "private_chat", "is_direct": True, "invite": [OWNER]})]
    [notice] = server.requests(f"rooms/{NOTICE_ROOM}/send/")
    assert notice[2]["msgtype"] == "m.notice" and "encryption off" in notice[2]["body"]
    assert not server.requests(f"rooms/{DM}/send/")

    server = FakeHomeserver({"next_batch": "second", "rooms": {"join": {DM: joined(ciphertext, msg("$skipped"))}}})
    restarted = make_block(server)
    restarted.bot_user_id = BOT
    restarted.ingest = AsyncMock()
    try:
        await restarted._sync(TOKEN)
    finally:
        await restarted._api.aclose()
    restarted.ingest.assert_not_awaited()
    assert not [call for call in server.calls if call[0] in ("POST", "PUT")]


@pytest.mark.asyncio
async def test_send_split_threads_replies_edits_reactions_typing_and_retry(make_block, monkeypatch):
    server = FakeHomeserver()
    server.failed_sends.append(httpx.Response(429, json={"errcode": "M_LIMIT_EXCEEDED", "retry_after_ms": 125}, headers={"Retry-After": "0"}))
    sleep = AsyncMock()
    monkeypatch.setattr("switchboard.blocks.matrix.api.asyncio.sleep", sleep)
    block = make_block(server)
    block.bot_user_id = BOT
    block.record_message(Incoming("home", GROUP, "$top", OWNER, "question"))
    try:
        assert await block.post("home", GROUP, "a" * 16000 + "b", root="$root", reply_to="$question") == ["$out1", "$out2"]
        assert await block.post("home", GROUP, "top level", root="$top", reply_to="$top") == "$out3"
        assert await block.edit("home", GROUP, "$out3", "changed") == "$out4"
        await block.ack(Incoming("home", GROUP, "$question", OWNER, "start"))
        await block.typing("home", GROUP)
    finally:
        await block._api.aclose()
    sleep.assert_awaited_once_with(0.125)
    first, retry, second, top, edit, react = server.requests(f"rooms/{GROUP}/send/")
    assert first == retry
    assert first[2] == {"msgtype": "m.text", "body": "a" * 16000, "m.relates_to": {
        "rel_type": "m.thread", "event_id": "$root", "is_falling_back": True, "m.in_reply_to": {"event_id": "$question"},
    }}
    assert second[2]["body"] == "b" and second[2]["m.relates_to"]["m.in_reply_to"]["event_id"] == "$out1"
    assert top[2]["m.relates_to"] == {"m.in_reply_to": {"event_id": "$top"}}
    assert edit[2] == {"msgtype": "m.text", "body": "* changed", "m.new_content": {"msgtype": "m.text", "body": "changed"},
                       "m.relates_to": {"rel_type": "m.replace", "event_id": "$out3"}}
    assert "/m.reaction/" in react[1] and react[2] == {"m.relates_to": {"rel_type": "m.annotation", "event_id": "$question", "key": "👀"}}
    assert server.requests(f"rooms/{GROUP}/typing/") == [("PUT", f"rooms/{GROUP}/typing/{BOT}", {"typing": True, "timeout": 30000})]


def test_rejected_token_stays_out_of_status_and_logs(make_block, caplog):
    server = FakeHomeserver()
    server.whoami_status = 401
    block = make_block(server)
    with TestClient(create_app(block.core), base_url=PUBLIC) as client:
        client.portal.call(lambda: until(lambda: block.missing() == ["Replace the Matrix bot access token."]))
        assert not block.connected() and block.bot_user_id is None
        assert TOKEN not in json.dumps(block.status())
    assert not server.requests("sync")
    assert TOKEN not in caplog.text
