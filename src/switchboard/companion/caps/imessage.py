from __future__ import annotations

import asyncio
import hashlib
import re
import shutil
import sqlite3
import sys
from collections import OrderedDict
from contextlib import closing, suppress
from pathlib import Path
from typing import Any

from ...imessage import AUTOMATION, FULL_DISK_ACCESS, HANDLE_ERROR, MAX_HANDLES, MAX_TEXT, normalize_handle, normalize_handles
from .base import ActionSpec, Capability, CapabilityError, JobContext

_MAX_WATCH_S = 840
_MAX_ROWID = 2**63 - 1
_POLL_S = 0.5
_APPLE_EPOCH = 978307200
_RECENT_S = 120
_RECENT_LIMIT = 2048
_SEND_TIMEOUT = 30
_SEND_FAILED = "Messages could not send the reply."
_READ_FAILED = "Messages could not read the chat database."
_SCRIPT = '''on run argv
set h to item 1 of argv
set t to item 2 of argv
tell application "Messages"
set svc to 1st account whose service type = iMessage
send t to participant h of svc
end tell
end run'''


def _typed_length(blob: bytes, start: int) -> tuple[int, int] | None:
    tag = blob[start:start + 1]
    if not tag:
        return None
    if tag[0] <= 0x7f:
        return tag[0], start + 1
    if tag[0] in (0x81, 0x82):
        end = start + (2 if tag[0] == 0x81 else 4) + 1
        if end <= len(blob):
            return int.from_bytes(blob[start + 1:end], "little"), end
    return None


def decode_attributed_body(blob: object) -> str | None:
    if not isinstance(blob, bytes) or not blob.startswith(b"\x04\x0bstreamtyped"):
        return None
    marker = blob.find(b"\x84\x08NSString")
    if marker < 0:
        return None
    field = re.match(rb"\x01(?:\x84\x84\x08NSObject\x00\x85|[\x92-\xff])\x84\x01\+", blob[marker + 10:marker + 28])
    if field is None:
        return None
    length = _typed_length(blob, marker + 10 + field.end())
    if length is None:
        return None
    count, start = length
    if count == 0 or start + count > len(blob):
        return None
    try:
        return blob[start:start + count].decode("utf-8")
    except UnicodeDecodeError:
        return None


def _own_handle(value: object) -> str | None:
    if isinstance(value, str) and value[:2].lower() in ("e:", "p:"):
        value = value[2:]
    return normalize_handle(value)


class IMessageCapability(Capability):
    id = "imessage"
    version = "1"
    title = "iMessage"
    actions = {
        "status": ActionSpec("Check access to Messages on this Mac.", {
            "type": "object", "properties": {}, "additionalProperties": False,
        }),
        "watch": ActionSpec("Watch direct messages from the specified owner handles.", {
            "type": "object", "properties": {
                "after": {"type": "integer", "minimum": 0, "maximum": _MAX_ROWID},
                "handles": {"type": "array", "minItems": 1, "maxItems": MAX_HANDLES, "items": {"type": "string"}},
                "max_s": {"type": "integer", "minimum": 1, "maximum": _MAX_WATCH_S},
            }, "required": ["after", "handles", "max_s"], "additionalProperties": False,
        }),
        "send": ActionSpec("Send text with Messages on this Mac.", {
            "type": "object", "properties": {
                "handle": {"type": "string"}, "text": {"type": "string", "minLength": 1, "maxLength": MAX_TEXT},
            }, "required": ["handle", "text"], "additionalProperties": False,
        }),
    }

    def __init__(self, path: Path | None = None):
        self.path = path if path is not None else Path.home() / "Library/Messages/chat.db"
        self._sent: OrderedDict[bytes, float] = OrderedDict()
        self._sending: set[bytes] = set()
        self._send_lock = asyncio.Lock()
        self._stop_watch = asyncio.Event()

    def _executable(self) -> str | None:
        return shutil.which("/usr/bin/osascript")

    def _open(self) -> sqlite3.Connection:
        db = sqlite3.connect(f"{self.path.absolute().as_uri()}?mode=ro", uri=True, timeout=0)
        db.row_factory = sqlite3.Row
        return db

    def _platform_reason(self) -> str | None:
        if sys.platform != "darwin":
            return "iMessage needs macOS."
        if self._executable() is None:
            return "Messages needs the macOS osascript command."
        return None

    @staticmethod
    def _cursor(db: sqlite3.Connection) -> int:
        return db.execute("SELECT COALESCE(MAX(ROWID), 0) FROM message").fetchone()[0]

    def available(self) -> str | None:
        if reason := self._platform_reason():
            return reason
        try:
            with closing(self._open()) as db:
                self._cursor(db)
        except (OSError, sqlite3.Error):
            return FULL_DISK_ACCESS
        return None

    @staticmethod
    def _account_columns(db: sqlite3.Connection) -> tuple[str, str]:
        columns = {row["name"] for row in db.execute("PRAGMA table_info(message)")}
        return ("account_login" if "account_login" in columns else "NULL",
                "destination_caller_id" if "destination_caller_id" in columns else "NULL")

    def _status(self) -> dict[str, Any]:
        try:
            with closing(self._open()) as db:
                cursor = self._cursor(db)
                accounts = sorted(self._accounts(db))
        except (OSError, sqlite3.Error):
            return {"ready": False, "reason": FULL_DISK_ACCESS, "cursor": 0}
        return {"ready": True, "cursor": cursor, **({"accounts": accounts} if accounts else {})}

    def _stamp(self) -> tuple[tuple[int, int, int] | None, ...]:
        stamps = []
        for path in (self.path, self.path.with_name(self.path.name + "-wal")):
            try:
                info = path.stat()
            except FileNotFoundError:
                stamps.append(None)
            else:
                stamps.append((info.st_ino, info.st_mtime_ns, info.st_size))
        return tuple(stamps)

    def _accounts(self, db: sqlite3.Connection) -> set[str]:
        login, destination = self._account_columns(db)
        rows = db.execute(f"SELECT login, destination FROM (SELECT {login} AS login, service, "
                          f"CASE WHEN is_from_me = 0 THEN {destination} END AS destination "
                          "FROM message ORDER BY ROWID DESC LIMIT 512) WHERE service = 'iMessage'")
        return {handle for row in rows for value in row if (handle := _own_handle(value))}

    def _batch(self, after: int) -> tuple[list[sqlite3.Row], set[str]]:
        with closing(self._open()) as db:
            accounts = self._accounts(db)
            rows = db.execute("""
                WITH batch AS (
                    SELECT ROWID AS rowid, guid, handle_id, text, attributedBody, date, is_from_me,
                           service, associated_message_type
                    FROM message WHERE ROWID > ? ORDER BY ROWID LIMIT 256
                )
                SELECT b.*, h.id AS handle, c.guid AS chat_guid, c.chat_identifier AS peer
                FROM batch b
                LEFT JOIN handle h ON h.ROWID = b.handle_id
                LEFT JOIN chat c ON c.ROWID = (
                    SELECT CASE WHEN COUNT(*) = 1 THEN MIN(chat_id) END
                    FROM chat_message_join WHERE message_id = b.rowid
                ) AND (SELECT COUNT(*) FROM chat_handle_join WHERE chat_id = c.ROWID) BETWEEN
                    CASE WHEN c.style = 45 THEN 0 ELSE 1 END AND 1
                ORDER BY b.rowid
            """, (after,)).fetchall()
            return rows, accounts

    async def invoke(self, action: str, args: dict[str, Any], ctx: JobContext) -> dict[str, Any]:
        if action not in self.actions or set(args) != self.actions[action].schema["properties"].keys():
            raise CapabilityError("Check the iMessage action arguments.")
        if reason := self._platform_reason():
            if action == "status":
                return {"ready": False, "reason": reason, "cursor": 0}
            raise CapabilityError(reason)
        if action == "status":
            return self._status()
        if action == "send":
            handle, text = normalize_handle(args["handle"]), args["text"]
            if not handle or not isinstance(text, str) or not 1 <= len(text) <= MAX_TEXT or "\0" in text:
                raise CapabilityError("Use an owner handle and text up to 8000 characters.")
            return await self._send(handle, text)
        after, max_s = args["after"], args["max_s"]
        if type(after) is not int or not 0 <= after <= _MAX_ROWID or type(max_s) is not int or not 1 <= max_s <= _MAX_WATCH_S:
            raise CapabilityError("Choose an iMessage cursor and a watch time up to 840 seconds.")
        try:
            handles = normalize_handles(args["handles"])
        except ValueError:
            raise CapabilityError(HANDLE_ERROR) from None
        if not handles:
            raise CapabilityError(HANDLE_ERROR)
        return await self._watch(after, frozenset(handles), max_s, ctx)

    async def _watch(self, cursor: int, handles: frozenset[str], max_s: int, ctx: JobContext) -> dict[str, int]:
        self._stop_watch.set()
        self._stop_watch = stopped = asyncio.Event()
        loop = asyncio.get_running_loop()
        deadline = loop.time() + max_s
        stamp = None
        if not cursor:
            try:
                with closing(self._open()) as db:
                    cursor = self._cursor(db)
            except (OSError, sqlite3.Error):
                raise CapabilityError(FULL_DISK_ACCESS) from None
        await ctx.progress({"cursor": cursor})
        while not stopped.is_set() and loop.time() < deadline:
            try:
                new_stamp = self._stamp()
                if stamp != new_stamp:
                    while not stopped.is_set() and loop.time() < deadline:
                        rows, accounts = self._batch(cursor)
                        for row in rows:
                            if stopped.is_set() or loop.time() >= deadline:
                                return {"cursor": cursor}
                            if event := self._message(row, handles, accounts):
                                await ctx.progress(event)
                            cursor = row["rowid"]
                        if len(rows) < 256:
                            break
                    stamp = new_stamp
            except sqlite3.Error as error:
                code = getattr(error, "sqlite_errorcode", 0) & 0xff
                if code not in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                    raise CapabilityError(FULL_DISK_ACCESS if code in (sqlite3.SQLITE_CANTOPEN, sqlite3.SQLITE_PERM) else _READ_FAILED) from None
            except OSError:
                raise CapabilityError(FULL_DISK_ACCESS) from None
            with suppress(TimeoutError):
                await asyncio.wait_for(stopped.wait(), timeout=min(_POLL_S, max(0, deadline - loop.time())))
        return {"cursor": cursor}

    def _message(self, row: sqlite3.Row, handles: frozenset[str], accounts: set[str]) -> dict[str, Any] | None:
        service, from_me = row["service"], bool(row["is_from_me"])
        if not row["chat_guid"] or not row["guid"] or service not in ("iMessage", "SMS") or row["associated_message_type"]:
            return None
        handle = normalize_handle(row["handle"])
        peer = normalize_handle(row["peer"])
        self_chat = service == "iMessage" and peer in accounts
        if from_me:
            if not self_chat:
                return None
            handle = peer
        if handle not in handles or (peer is not None and handle != peer):
            return None
        text = row["text"] or decode_attributed_body(row["attributedBody"])
        if not isinstance(text, str) or not text.replace("\ufffc", "").strip() or "\0" in text:
            return None
        if self_chat:
            digest = hashlib.sha256(text.encode("utf-8")).digest()
            if digest in self._sending or self._sent.get(digest, float("-inf")) > asyncio.get_running_loop().time() - _RECENT_S:
                return None
        date = int(row["date"] or 0)
        if abs(date) >= 10**12:
            date /= 10**9
        return {"rowid": row["rowid"], "guid": row["guid"], "handle": handle, "chat_guid": row["chat_guid"],
                "text": text, "date_unix": _APPLE_EPOCH + date, "from_me": from_me, "service": service}

    async def _send(self, handle: str, text: str) -> dict[str, Any]:
        executable = self._executable()
        if executable is None:
            raise CapabilityError(_SEND_FAILED)
        try:
            digest = hashlib.sha256(text.encode("utf-8")).digest()
            async with self._send_lock:
                self._sending.add(digest)
                may_have_sent = False
                try:
                    process = await asyncio.create_subprocess_exec(
                        executable, "-e", _SCRIPT, "--", handle, text,
                        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
                    )
                    try:
                        _, stderr = await asyncio.wait_for(process.communicate(), timeout=_SEND_TIMEOUT)
                    except (TimeoutError, asyncio.CancelledError):
                        may_have_sent = True
                        if process.returncode is None:
                            with suppress(ProcessLookupError):
                                process.kill()
                        await process.wait()
                        raise
                    if process.returncode:
                        raise CapabilityError(AUTOMATION if re.search(rb"\(-1743\)\s*$", stderr) else _SEND_FAILED)
                    may_have_sent = True
                finally:
                    if may_have_sent:
                        self._sent[digest] = asyncio.get_running_loop().time()
                        self._sent.move_to_end(digest)
                        if len(self._sent) > _RECENT_LIMIT:
                            self._sent.popitem(last=False)
                    self._sending.discard(digest)
        except (OSError, TimeoutError, UnicodeError):
            raise CapabilityError(_SEND_FAILED) from None
        return {"sent": True}
