from __future__ import annotations

import asyncio
import json
import sqlite3
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest

from switchboard.companion import client
from switchboard.companion.caps import imessage, registry
from switchboard.companion.caps.base import CapabilityError, JobContext
from switchboard.imessage import AUTOMATION, FULL_DISK_ACCESS

OWNER = "owner@example.test"
ALIAS = "+12025550123"
OTHER = "other@example.test"
MAC = "mac@example.test"
OSASCRIPT = "/fake/osascript"


@pytest.mark.asyncio
async def test_unacknowledged_watch_progress_fails_the_job():
    posts = []

    async def accept(request):
        posts.append(json.loads(request.content))
        return httpx.Response(500 if "progress" in posts[-1] else 200)

    async def invoke(action, args, ctx):
        await ctx.progress({"cursor": 12})
        pytest.fail("Watch advanced past unacknowledged progress")

    cap = SimpleNamespace(actions={"watch": object()}, invoke=invoke)
    async with httpx.AsyncClient(base_url="https://swb.example.test/companion/", transport=httpx.MockTransport(accept)) as http:
        async with asyncio.TaskGroup() as results:
            await client._execute(http, {"imessage": cap}, "test-job", "imessage", "watch", {}, Mock(), results.create_task)
    assert posts == [{"job_id": "test-job", "progress": {"cursor": 12}},
                     {"job_id": "test-job", "ok": False, "error": "SwB could not accept iMessage progress."}]


ATTRIBUTED_PREFIX = (
    b"\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x19NSMutableAttributedString"
    b"\x00\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85"
    b"\x92\x84\x84\x84\x0fNSMutableString\x01\x84\x84\x08NSString\x01\x95\x84\x01+"
)


def _typed_uint(number: int) -> bytes:
    if number < 128:
        return bytes([number])
    if number < 32768:
        return b"\x81" + number.to_bytes(2, "little")
    return b"\x82" + number.to_bytes(4, "little")


def _attributed_body(text: str) -> bytes:
    raw = text.encode("utf-8")
    units = len(text.encode("utf-16-le")) // 2
    return (
        ATTRIBUTED_PREFIX + _typed_uint(len(raw)) + raw
        + b"\x86\x84\x02iI\x01" + _typed_uint(units)
        + b"\x92\x84\x84\x84\x0cNSDictionary\x00\x95\x84\x01i\x00\x86\x86"
    )


@pytest.fixture
def chat_db(tmp_path):
    path = tmp_path / "Messages #1" / "chat.db"
    path.parent.mkdir()
    with closing(sqlite3.connect(path)) as writer:
        assert writer.execute("PRAGMA journal_mode = WAL").fetchone() == ("wal",)
        writer.execute("PRAGMA wal_autocheckpoint = 0")
        writer.executescript("""
            CREATE TABLE message (
                guid TEXT, handle_id INTEGER, text TEXT, attributedBody BLOB, date INTEGER,
                is_from_me INTEGER, service TEXT, associated_message_type INTEGER,
                account_login TEXT, destination_caller_id TEXT
            );
            CREATE TABLE handle (id TEXT);
            CREATE TABLE chat (guid TEXT, chat_identifier TEXT, style INTEGER);
            CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
            CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
            INSERT INTO handle (rowid, id) VALUES
                (1, 'OWNER@EXAMPLE.TEST'), (2, 'other@example.test'), (3, '+1 (202) 555-0123');
            INSERT INTO chat (rowid, guid, chat_identifier, style) VALUES
                (1, 'owner-chat', 'owner@example.test', 45),
                (2, 'other-chat', 'other@example.test', 45),
                (3, 'group-chat', 'chat123', 43),
                (4, 'phone-chat', '+12025550123', 43),
                (5, 'misclassified-group', 'chat456', 45);
            INSERT INTO chat_handle_join (chat_id, handle_id) VALUES
                (1, 1), (2, 2), (3, 1), (3, 2), (4, 3), (5, 1), (5, 2);
        """)
        yield path, writer


def _message(writer, guid, *, chat=1, sender=1, text=None, body=None, date=0, from_me=0,
             service="iMessage", reaction=0, login=None, destination=None) -> int:
    rowid = writer.execute("""
        INSERT INTO message (
            guid, handle_id, text, attributedBody, date, is_from_me, service,
            associated_message_type, account_login, destination_caller_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING rowid
    """, (guid, sender, text, body, date, from_me, service, reaction, login, destination)).fetchone()[0]
    if chat is not None:
        writer.execute("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)", (chat, rowid))
    writer.commit()
    return rowid


@pytest.fixture
def cap(chat_db, monkeypatch):
    monkeypatch.setattr(imessage, "sys", SimpleNamespace(platform="darwin"))
    monkeypatch.setattr(imessage, "_POLL_S", 0.01)
    capability = imessage.IMessageCapability(chat_db[0])
    monkeypatch.setattr(capability, "_executable", lambda: OSASCRIPT)
    return capability


def _job(progress=None) -> JobContext:
    return JobContext("imessage-job", progress if progress is not None else AsyncMock(), AsyncMock())


def _process(returncode=0, stderr=b""):
    return SimpleNamespace(
        returncode=returncode, communicate=AsyncMock(return_value=(None, stderr)), kill=Mock(), wait=AsyncMock(),
    )


@pytest.mark.parametrize("text", ["Hello 🐈", "é" * 64, "猫" * 10923], ids=["inline", "u16", "u32"])
def test_decode_attributed_body(text):
    assert imessage.decode_attributed_body(_attributed_body(text)) == text


@pytest.mark.parametrize(
    "blob",
    [
        None, b"NSString\x01\x95\x84\x01+\x05hello", ATTRIBUTED_PREFIX,
        ATTRIBUTED_PREFIX + b"\x81\x04", ATTRIBUTED_PREFIX + b"\x82\x01\x00\x00",
        ATTRIBUTED_PREFIX + b"\x05hi", ATTRIBUTED_PREFIX + b"\x01\xff", ATTRIBUTED_PREFIX + b"\x80hi",
    ],
)
def test_reject_malformed_attributed_body(blob):
    assert imessage.decode_attributed_body(blob) is None


async def test_platform_gate(chat_db, monkeypatch):
    monkeypatch.setattr(imessage, "sys", SimpleNamespace(platform="linux"))
    capability = imessage.IMessageCapability(chat_db[0])
    assert capability.available() == "iMessage needs macOS."
    assert await capability.invoke("status", {}, _job()) == {
        "ready": False, "reason": "iMessage needs macOS.", "cursor": 0,
    }
    with pytest.raises(CapabilityError, match="needs macOS"):
        await capability.invoke("send", {"handle": OWNER, "text": "hello"}, _job())


def test_i_message_registry_is_opt_in(cap, tmp_path, monkeypatch):
    create = Mock(return_value=cap)
    monkeypatch.setattr(imessage, "IMessageCapability", create)
    assert registry(("drop",), tmp_path)[0].keys() == {"drop"}
    create.assert_not_called()
    assert registry(("imessage",), tmp_path) == ({"imessage": cap}, {})
    create.assert_called_once_with()


async def test_status_reports_osascript_and_full_disk_access(cap, tmp_path, monkeypatch):
    cap.path = tmp_path / "missing.db"
    assert await cap.invoke("status", {}, _job()) == {"ready": False, "reason": FULL_DISK_ACCESS, "cursor": 0}
    assert not cap.path.exists()

    monkeypatch.setattr(cap, "_executable", lambda: None)
    assert "osascript" in cap.available()
    assert "osascript" in (await cap.invoke("status", {}, _job()))["reason"]


async def test_status_reads_wal_and_reports_only_own_account_handles(cap, chat_db):
    path, writer = chat_db
    _message(writer, "incoming", text="hello", login="E:MAC@EXAMPLE.TEST", destination="P:+1 (202) 555-0123")
    last = _message(writer, "outgoing", text="response", from_me=1, login="E:MAC@EXAMPLE.TEST", destination=OWNER)
    assert path.with_name("chat.db-wal").stat().st_size > 0
    assert cap.available() is None
    ready = await cap.invoke("status", {}, _job())
    assert ready == {"ready": True, "cursor": last, "accounts": [ALIAS, MAC]}
    with closing(cap._open()) as reader, pytest.raises(sqlite3.OperationalError, match="readonly"):
        reader.execute("DELETE FROM message")


async def test_watch_only_fresh_direct_owner_text_and_resume(cap, chat_db):
    path, writer = chat_db
    historical = _message(writer, "old", text="history")
    writer.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    events = asyncio.Queue()
    progress = AsyncMock(side_effect=events.put)
    args = {"after": 0, "handles": ["  OWNER@EXAMPLE.TEST ", "+1 (202) 555-0123"], "max_s": 1}
    watch = asyncio.create_task(cap.invoke("watch", args, _job(progress)))
    try:
        assert await asyncio.wait_for(events.get(), 2) == {"cursor": historical}
        _message(writer, "stranger", chat=2, sender=2, text="skip")
        _message(writer, "group", chat=3, text="skip")
        _message(writer, "group-with-direct-style", chat=5, text="skip")
        _message(writer, "unlinked", chat=None, text="skip")
        _message(writer, "reaction", text="skip", reaction=2000)
        _message(writer, "attachment")
        _message(writer, "whitespace", text=" \n\t ")
        _message(writer, "unsupported-service", text="skip", service="RCS")
        first = _message(
            writer, "direct", text="plain text", body=_attributed_body("use only the plain text"), date=1_500_250_000_000,
        )
        direct = {
            "rowid": first, "guid": "direct", "handle": OWNER, "chat_guid": "owner-chat",
            "text": "plain text", "date_unix": 978308700.25, "from_me": False, "service": "iMessage",
        }
        assert await asyncio.wait_for(events.get(), 2) == direct
        assert path.with_name("chat.db-wal").stat().st_size > 0

        second = _message(writer, "sms", chat=4, sender=3, body=_attributed_body("你好 🐈"), date=20, service="SMS")
        tail = _message(writer, "trailing-filtered-row", chat=2, sender=2, text="skip", service="SMS")
        assert await watch == {"cursor": tail}
    finally:
        if not watch.done():
            watch.cancel()
            await asyncio.gather(watch, return_exceptions=True)

    assert [call.args[0] for call in progress.call_args_list] == [
        {"cursor": historical}, direct,
        {"rowid": second, "guid": "sms", "handle": ALIAS, "chat_guid": "phone-chat",
         "text": "你好 🐈", "date_unix": 978307220, "from_me": False, "service": "SMS"},
    ]

    new = _message(writer, "after-restart", text="new")
    resumed = AsyncMock()
    assert await cap.invoke("watch", {**args, "after": tail}, _job(resumed)) == {"cursor": new}
    assert [call.args[0].get("rowid") for call in resumed.call_args_list] == [None, new]
    assert resumed.call_args_list[0].args[0] == {"cursor": tail}


async def test_self_chat_accepts_account_and_confirmed_alias_but_suppresses_own_reply(cap, chat_db, monkeypatch):
    _, writer = chat_db
    cursor = _message(writer, "alias-proof", chat=2, sender=2, text="past inbound", login=OWNER, destination=ALIAS)
    process = _process()
    started, finish = asyncio.Event(), asyncio.Event()

    async def communicate():
        started.set()
        await finish.wait()
        return None, b""

    process.communicate.side_effect = communicate
    monkeypatch.setattr(imessage.asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    reply = "The companion's reply"
    args = {"handles": [OWNER, ALIAS, OTHER], "max_s": 1}
    send = asyncio.create_task(cap.invoke("send", {"handle": OWNER, "text": reply}, _job()))
    in_flight = AsyncMock()
    try:
        await asyncio.wait_for(started.wait(), 2)
        early_echo = _message(writer, "reply-while-sending", sender=None, text=reply, from_me=1, login=OWNER)
        assert await cap.invoke("watch", {**args, "after": cursor}, _job(in_flight)) == {"cursor": early_echo}
        in_flight.assert_awaited_once_with({"cursor": cursor})
    finally:
        finish.set()
        assert await send == {"sent": True}

    _message(writer, "self-reply", sender=None, text=reply, from_me=1, login=OWNER)
    _message(writer, "self-reply-inbound-copy", text=reply, login=OWNER, destination=OWNER)
    _message(writer, "not-a-self-chat", chat=2, sender=2, text="private", from_me=1, login=OWNER, destination=OTHER)
    _message(writer, "separate-inbound", chat=2, sender=2, text=reply, login=OWNER)
    _message(writer, "self", sender=None, text="from the iPhone", from_me=1, login="E:OWNER@EXAMPLE.TEST")
    last = _message(writer, "self-alias", chat=4, sender=3, text="from the phone alias", from_me=1, login=OWNER)
    progress = AsyncMock()
    assert await cap.invoke("watch", {**args, "after": early_echo}, _job(progress)) == {"cursor": last}
    checkpoint, *messages = (call.args[0] for call in progress.call_args_list)
    assert checkpoint == {"cursor": early_echo}
    assert [(event["guid"], event["handle"], event["from_me"]) for event in messages] == [
        ("separate-inbound", OTHER, False), ("self", OWNER, True), ("self-alias", ALIAS, True),
    ]


async def test_send_uses_fixed_script_and_separate_arguments(cap, monkeypatch):
    process = _process()
    launch = AsyncMock(return_value=process)
    monkeypatch.setattr(imessage.asyncio, "create_subprocess_exec", launch)
    text = '-e "message"\nend tell\n$(unexpected); — 🐈'
    for handle, body in [(" OWNER@EXAMPLE.TEST ", text), ("+1 (202) 555-0123", "next")]:
        assert await cap.invoke("send", {"handle": handle, "text": body}, _job()) == {"sent": True}

    first, second = launch.call_args_list
    assert first.args[:2] == second.args[:2] == (OSASCRIPT, "-e")
    assert first.args[2] == second.args[2]
    assert 'send t to participant h of svc' in first.args[2]
    assert first.args[3:] == ("--", OWNER, text)
    assert second.args[3:] == ("--", ALIAS, "next")
    assert first.kwargs == second.kwargs == {
        "stdin": asyncio.subprocess.DEVNULL, "stdout": asyncio.subprocess.DEVNULL, "stderr": asyncio.subprocess.PIPE,
    }


@pytest.mark.parametrize(
    ("stderr", "expected"),
    [
        (b"execution error: private fixture text (-1743)\n", AUTOMATION),
        (b"execution error: private fixture text (-1708)\n", "Messages could not send the reply."),
    ],
)
async def test_send_maps_errors_without_exposing_osascript_stderr(cap, monkeypatch, stderr, expected):
    process = _process(1, stderr)
    monkeypatch.setattr(imessage.asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    with pytest.raises(CapabilityError) as error:
        await cap.invoke("send", {"handle": OWNER, "text": "hello"}, _job())
    assert str(error.value) == expected


async def test_send_timeout_kills_and_reaps_osascript(cap, monkeypatch):
    process = _process(None)

    async def wait_forever():
        await asyncio.Future()

    process.communicate.side_effect = wait_forever
    monkeypatch.setattr(imessage, "_SEND_TIMEOUT", 0.01)
    monkeypatch.setattr(imessage.asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    with pytest.raises(CapabilityError, match="could not send"):
        await cap.invoke("send", {"handle": OWNER, "text": "hello"}, _job())
    process.kill.assert_called_once_with()
    process.wait.assert_awaited_once_with()


@pytest.mark.parametrize(("action", "args"), [
    ("unknown", {}),
    ("status", {"extra": True}),
    ("send", {"handle": OWNER, "text": "hello", "extra": True}),
    ("send", {"handle": OWNER}),
    ("send", {"handle": OWNER, "text": ""}),
    ("send", {"handle": OWNER, "text": "hi\0"}),
    ("send", {"handle": OWNER, "text": "x" * 8001}),
    ("send", {"handle": "invalid", "text": "hello"}),
    ("watch", {"after": 0, "handles": [OWNER], "max_s": 1, "extra": True}),
    ("watch", {"after": True, "handles": [OWNER], "max_s": 1}),
    ("watch", {"after": -1, "handles": [OWNER], "max_s": 1}),
    ("watch", {"after": 2**63, "handles": [OWNER], "max_s": 1}),
    ("watch", {"after": 0, "handles": [OWNER], "max_s": True}),
    ("watch", {"after": 0, "handles": [OWNER], "max_s": 841}),
    ("watch", {"after": 0, "handles": [], "max_s": 1}),
    ("watch", {"after": 0, "handles": [OWNER] * 9, "max_s": 1}),
    ("watch", {"after": 0, "handles": [OWNER, 7], "max_s": 1}),
])
async def test_validate_action_arguments_before_io(cap, monkeypatch, action, args):
    launch = AsyncMock(side_effect=AssertionError("invalid send launched osascript"))
    monkeypatch.setattr(imessage.asyncio, "create_subprocess_exec", launch)
    monkeypatch.setattr(cap, "_open", Mock(side_effect=AssertionError("invalid access opened chat.db")))
    with pytest.raises(CapabilityError):
        await cap.invoke(action, args, _job())
    launch.assert_not_awaited()
