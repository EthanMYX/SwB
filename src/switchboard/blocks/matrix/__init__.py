from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import re
from dataclasses import replace
from typing import TYPE_CHECKING, Any, AsyncIterator
from urllib.parse import quote, urlsplit
from uuid import uuid4

from ...chat import RETENTION_S, ChatBlock, Incoming, Persona, Space
from ...chat_routing import ChannelCaps
from ...chat_setup import main_setup_step
from .. import BlockError, Call, Manifest
from .api import TOKEN, MatrixAPI, MatrixError, homeserver_url

if TYPE_CHECKING:
    from ...auth import Principal
    from ...core import Switchboard

log = logging.getLogger(__name__)
USER_ID = re.compile(r"@[^:\s]+:[^/\s]+")
ROOM_ID = re.compile(r"![^\s]+")
EVENT_ID = re.compile(r"\$[^\s]+")
TYPING_MS = 30000
SYNC_MS = 30000
ROOM_STATE = ["m.room.member", "m.room.encryption"]
NOTICE = "Create the Matrix room with encryption off to use SwB."

SCHEMA = """
CREATE TABLE IF NOT EXISTS matrix_rooms (
  scope TEXT NOT NULL, room TEXT NOT NULL, space TEXT, inviter TEXT,
  direct INTEGER NOT NULL DEFAULT 0, encrypted INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, room)
);
CREATE TABLE IF NOT EXISTS matrix_message_threads (
  scope TEXT NOT NULL, room TEXT NOT NULL, event TEXT NOT NULL, thread TEXT, at REAL NOT NULL,
  PRIMARY KEY (scope, room, event)
);
"""


def _object(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _events(container: dict[str, Any], field: str) -> list[dict[str, Any]]:
    events = _object(container.get(field)).get("events")
    return [event for event in events if isinstance(event, dict)] if isinstance(events, list) else []


def _address(body: str, user: str, display_name: str | None) -> tuple[bool, str]:
    text = body.lstrip()
    names = [(user, 0)]
    if display_name:
        names.append((display_name, re.IGNORECASE))
        if not display_name.startswith("@"):
            names.append((f"@{display_name}", re.IGNORECASE))
    for name, flags in names:
        if found := re.match(rf"{re.escape(name)}(?=$|[\s,:])", text, flags):
            return True, text[found.end():].lstrip(" \t\r\n,:")
    return False, body


class MatrixBlock(ChatBlock):
    platform = "matrix"
    connect_kinds = ("matrix",)
    caps = ChannelCaps(dm=True, groups=True, threads=True, mentions=True, native_commands=None, edit=True,
                       reactions=True, attachments_in=False, attachments_out=False, typing=True, persona=False,
                       owner_only=False, max_text=16000)
    typing_interval = 25.0
    manifest = Manifest(id="matrix", title="Matrix", kind="both", level_out="L3", level_in="events",
                        verbs={"reply": "reply"}, tools=("post", "status", "provision"),
                        secrets=("MATRIX_BOT_TOKEN",),
                        config_schema={"properties": {
                            "homeserver": {"type": "string", "format": "uri"},
                            "project": {"type": "string"}, "default_target": {"type": "string"},
                            "spaces": {"type": "object", "additionalProperties": {"properties": {
                                "owner_ids": {"type": "array", "items": {"type": "string"}},
                                "rooms": {"type": "array", "items": {"type": "string"}},
                            }}},
                        }})
    id_re = re.compile(rf"(?:{USER_ID.pattern}|{ROOM_ID.pattern})\Z")
    token_re = TOKEN
    token_hint = "Matrix bot access token"

    def __init__(self, core: Switchboard, config: dict[str, Any]):
        self.homeserver = homeserver_url(config.get("homeserver"))
        if "token_env" in config and (not isinstance(token_env := config["token_env"], str)
                                       or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", token_env)):
            raise BlockError("Matrix token_env must name an environment variable.")
        spaces = config.get("spaces")
        if spaces is not None and not isinstance(spaces, dict):
            raise BlockError("Matrix spaces must be a mapping.")
        super().__init__(core, {**config, "spaces": spaces or {"default": {}}})
        self.manifest = replace(self.manifest, network=(urlsplit(self.homeserver).hostname,))
        self._rooms: dict[str, str] = {}
        catchalls = []
        for label, raw in self.config["spaces"].items():
            rooms = raw.get("rooms", [])
            if not isinstance(rooms, list) or any(not isinstance(room, str) or not ROOM_ID.fullmatch(room) for room in rooms):
                raise BlockError(f"blocks.{self.name}.spaces.{label}.rooms: expected Matrix room IDs")
            if not rooms:
                catchalls.append(label)
            for room in rooms:
                if room in self._rooms:
                    raise BlockError(f"blocks.{self.name}.spaces.{label}.rooms: room already belongs to a space")
                self._rooms[room] = label
        self._catchalls = tuple(catchalls)
        self._api = MatrixAPI(self.homeserver, config.get("transport"))
        self.bot_user_id: str | None = None
        self._connection: asyncio.Task[None] | None = None
        self._connection_lock = asyncio.Lock()
        self._running = self._online = self._rejected = False
        self._direct: dict[str, list[str]] = {}
        self._members: dict[str, dict[str, dict[str, Any]]] = {}
        core.store.db.executescript(SCHEMA)

    def _space(self, label: str, raw: Any) -> Space:
        where = f"blocks.{self.name}.spaces.{label}"
        if not isinstance(raw, dict):
            raise BlockError(f"{where}: expected a mapping")
        users = raw.get("owner_ids", [])
        known = raw.get("known", {})
        command_senders = raw.get("command_senders", [])
        if (not isinstance(users, list) or not isinstance(known, dict) or not isinstance(command_senders, list)
                or any(not isinstance(user, str) or not USER_ID.fullmatch(user) for user in (*users, *known, *command_senders))):
            raise BlockError(f"{where}: owner_ids, known and command_senders must use Matrix user IDs")
        return super()._space(label, {"project": self.config.get("project"),
                                      "default_target": self.config.get("default_target"), **raw})

    def connected(self) -> bool:
        return self._online

    def missing(self) -> list[str]:
        if self._rejected:
            return ["Replace the Matrix bot access token."]
        if not self.token():
            return ["Save the Matrix bot access token."]
        return []

    def setup(self) -> dict[str, Any]:
        return {"homeserver": self.homeserver, "bot_user_id": self.bot_user_id, "claim_pending": self.claim_pending()}

    def get_token_steps(self) -> list[str]:
        return ["Create a bot account on your homeserver.", "Copy its Matrix access token."]

    def owner_hint(self) -> str:
        return "Set owner_ids to your Matrix user ID."

    def space_candidates(self, project: str | None) -> list[dict[str, Any]]:
        direct = {room for rooms in self._direct.values() for room in rooms}
        out = []
        for room in self._members:
            if room in self._rooms or room in direct or not ROOM_ID.fullmatch(room):
                continue
            label = "room-" + re.sub(r"[^a-z0-9]+", "-", room.lower()).strip("-")[:24]
            out.append({"name": room, "settings": {"spaces": {label: {"rooms": [room], **({"project": project} if project else {})}}}})
        return out

    def owner_candidates(self) -> list[tuple[str, str | None]]:
        return [(user, None) for user in reversed(self._direct) if user != self.bot_user_id]

    async def connect_steps(self, kind: str, principal: Principal, project: str | None, choose: dict[str, Any] | None) -> dict[str, Any]:
        out = await super().connect_steps(kind, principal, project, choose)
        steps = [step for step in out["next"] if not step.get("optional")]
        out["next"] = await main_setup_step(self.core, principal, self) if self.connected() and not steps else steps
        return out

    @contextlib.asynccontextmanager
    async def _matrix_lifespan(self) -> AsyncIterator[None]:
        try:
            async with super().lifespan():
                self._running = bool(self.config.get("connect", True))
                await self.secret_saved("bot_token")
                try:
                    yield
                finally:
                    self._running = False
                    await self.secret_saved("bot_token")
        finally:
            await self._api.aclose()

    def lifespan(self) -> contextlib.AbstractAsyncContextManager[None]:
        return self._matrix_lifespan()

    async def secret_saved(self, name: str) -> None:
        if name != "bot_token":
            return
        async with self._connection_lock:
            if self._connection is not None:
                self._connection.cancel()
                await asyncio.gather(self._connection, return_exceptions=True)
                self._connection = None
            self._online = self._rejected = False
            self.bot_user_id = None
            self._members.clear()
            self._direct.clear()
            if self._running and (token := self.token()):
                self._connection = asyncio.create_task(self._connect(token), name=f"{self.name}-sync")

    @property
    def _store_scope(self) -> str:
        return json.dumps([self.name, self.homeserver, self.bot_user_id], separators=(",", ":"))

    def _get(self, key: str) -> str | None:
        row = self.core.store.one("SELECT value FROM block_state WHERE block = ? AND key = ?", (self.name, f"matrix:{self._store_scope}:{key}"))
        return row["value"] if row else None

    def _save(self, key: str, value: str) -> None:
        self.core.store.x("INSERT OR REPLACE INTO block_state(block, key, value) VALUES (?,?,?)",
                          (self.name, f"matrix:{self._store_scope}:{key}", value))

    def _room(self, channel: str) -> dict[str, Any]:
        row = self.core.store.one("SELECT * FROM matrix_rooms WHERE scope = ? AND room = ?", (self._store_scope, channel))
        return dict(row) if row else {}

    def _save_room(self, channel: str, *, space: str | None = None, inviter: str | None = None,
                   direct: bool = False, encrypted: bool = False, notified: bool = False) -> None:
        self.core.store.x(
            """INSERT INTO matrix_rooms(scope, room, space, inviter, direct, encrypted, notified) VALUES (?,?,?,?,?,?,?)
               ON CONFLICT(scope, room) DO UPDATE SET space = COALESCE(excluded.space, matrix_rooms.space),
               inviter = COALESCE(excluded.inviter, matrix_rooms.inviter), direct = MAX(excluded.direct, matrix_rooms.direct),
               encrypted = MAX(excluded.encrypted, matrix_rooms.encrypted), notified = MAX(excluded.notified, matrix_rooms.notified)""",
            (self._store_scope, channel, space, inviter, direct, encrypted, notified),
        )

    def space_for(self, channel: str) -> str | None:
        if channel in self._rooms:
            return self._rooms[channel]
        room = self._room(channel)
        if (label := room.get("space")) in self.spaces:
            if label in self._catchalls or room.get("inviter") is None:
                return label
        return self._catchalls[0] if len(self._catchalls) == 1 else None

    def mode_inventory(self) -> dict[tuple[str, str], tuple[str | None, str, str | None]]:
        bound = self.core.store.q("SELECT room FROM matrix_rooms WHERE scope = ? AND space IS NOT NULL", (self._store_scope,))
        rooms = set(self._rooms) | self._members.keys() | {row["room"] for row in bound}
        return {(space, room): (None, "channel", None) for room in rooms if (space := self.space_for(room))}

    async def _connect(self, token: str) -> None:
        await self.core.updates.wait_until_live()
        if not self.token_re.fullmatch(token):
            self._rejected = True
            self.report_bot_credential(token, False)
            return
        delay = 1
        while True:
            try:
                if self.bot_user_id is None:
                    identity = await self._api.request(token, "GET", "account/whoami")
                    if not isinstance(user := identity.get("user_id"), str) or not USER_ID.fullmatch(user):
                        raise MatrixError()
                    self.bot_user_id = user
                    self.report_bot_credential(token, True)
                    self._direct = json.loads(self._get("direct") or "{}")
                    self.core.store.x("DELETE FROM matrix_message_threads WHERE scope = ? AND at < ?",
                                      (self._store_scope, self.core.clock() - RETENTION_S))
                if self.refreshed_at is None:
                    await self.refresh()
                await self._sync(token)
                self._online = True
                delay = 1
            except MatrixError as exc:
                self._online = False
                if exc.status == 401:
                    self._rejected = True
                    self.bot_user_id = None
                    self.report_bot_credential(token, False)
                    return
                log.warning("%s sync: %s", self.name, exc)
                await asyncio.sleep(max(delay, exc.retry_after or 0))
                delay = min(60, delay * 2)
            except Exception:
                self._online = False
                log.warning("%s sync: update processing failed", self.name)
                await asyncio.sleep(delay)
                delay = min(60, delay * 2)

    async def _sync(self, token: str) -> None:
        since = self._get("since")
        sync_filter = {
            "presence": {"types": []},
            "account_data": {"types": ["m.direct"]},
            "room": {
                "ephemeral": {"types": []}, "account_data": {"types": []},
                "state": {"types": ROOM_STATE},
                "timeline": {"types": ["m.room.message", "m.room.encrypted", *ROOM_STATE], "limit": 50 if since else 0},
            },
        }
        params = {"filter": json.dumps(sync_filter, separators=(",", ":")), "timeout": SYNC_MS if since else 0}
        if since:
            params["since"] = since
        data = await self._api.request(token, "GET", "sync", params=params, retry=False)
        if not isinstance(next_batch := data.get("next_batch"), str) or not next_batch:
            raise MatrixError()
        for event in _events(data, "account_data"):
            if event.get("type") == "m.direct" and isinstance(content := event.get("content"), dict):
                self._direct = {user: [room for room in rooms if isinstance(room, str) and ROOM_ID.fullmatch(room)]
                                for user, rooms in content.items() if USER_ID.fullmatch(user) and isinstance(rooms, list)}
                self._save("direct", json.dumps(self._direct))
        rooms = _object(data.get("rooms"))
        for channel, invite in _object(rooms.get("invite")).items():
            if ROOM_ID.fullmatch(channel):
                await self._invite(token, channel, _events(_object(invite), "invite_state"))
        for channel in _object(rooms.get("leave")):
            self._members.pop(channel, None)
        for channel, joined in _object(rooms.get("join")).items():
            if ROOM_ID.fullmatch(channel) and (label := self.space_for(channel)):
                await self._receive_room(token, label, channel, _object(joined), initial=since is None)
        if next_batch != since:
            self._save("since", next_batch)
        else:
            await asyncio.sleep(0.1)

    async def _invite(self, token: str, channel: str, events: list[dict[str, Any]]) -> None:
        for event in events:
            content = _object(event.get("content"))
            if (event.get("type") != "m.room.member" or event.get("state_key") != self.bot_user_id
                    or content.get("membership") != "invite" or not isinstance(sender := event.get("sender"), str)):
                continue
            placed = self.space_for(channel)
            labels = [label for label in ((placed,) if placed else self._catchalls)
                      if sender in self.owners(self.spaces[label])]
            if len(labels) != 1:
                return
            try:
                await self._api.request(token, "POST", f"join/{quote(channel, safe='')}", json={})
            except MatrixError as exc:
                if exc.status in (403, 404):
                    return
                raise
            self._save_room(channel, space=labels[0], inviter=sender, direct=content.get("is_direct") is True,
                            encrypted=any(e.get("type") == "m.room.encryption" for e in events))
            return

    async def _joined_members(self, token: str, channel: str) -> dict[str, dict[str, Any]]:
        data = await self._api.request(token, "GET", f"rooms/{quote(channel, safe='')}/joined_members")
        if not isinstance(members := data.get("joined"), dict):
            raise MatrixError()
        return members

    async def _receive_room(self, token: str, label: str, channel: str, data: dict[str, Any], *, initial: bool) -> None:
        timeline = _events(data, "timeline")
        events = [*_events(data, "state"), *timeline]
        room = self._room(channel)
        encrypted = any(event.get("type") in ("m.room.encryption", "m.room.encrypted") for event in events)
        if encrypted and not room.get("encrypted"):
            self._save_room(channel, encrypted=True)
        if encrypted or room.get("encrypted"):
            if not room.get("notified"):
                await self._encrypted_notice(token, label, channel, room.get("inviter"))
            return
        if _object(data.get("timeline")).get("limited") or any(event.get("type") == "m.room.member" for event in events):
            self._members.pop(channel, None)
        if initial:
            return
        messages = [event for event in timeline if event.get("type") == "m.room.message" and event.get("sender") != self.bot_user_id]
        if not messages:
            return
        if channel not in self._members:
            try:
                self._members[channel] = await self._joined_members(token, channel)
            except MatrixError as exc:
                if exc.status in (403, 404):
                    return
                raise
        members = self._members[channel]
        space = self.spaces[label]
        others = members.keys() - {self.bot_user_id}
        dm = (bool(room.get("direct")) or any(channel in rooms for rooms in self._direct.values())
              or len(members) == 2 and self.bot_user_id in members
              and any(self.may_command(space, user) or user in space.known for user in others))
        for event in messages:
            await self._receive(label, channel, event, members, dm)

    async def _receive(self, label: str, channel: str, event: dict[str, Any], members: dict[str, dict[str, Any]], dm: bool) -> None:
        sender, event_id = event.get("sender"), event.get("event_id")
        content = _object(event.get("content"))
        if (not isinstance(sender, str) or not USER_ID.fullmatch(sender) or sender == self.bot_user_id
                or not isinstance(event_id, str) or not EVENT_ID.fullmatch(event_id)
                or content.get("msgtype") not in ("m.text", "m.emote") or not isinstance(body := content.get("body"), str)):
            return
        relation = _object(content.get("m.relates_to"))
        if relation.get("rel_type") == "m.replace":
            return
        thread = relation.get("event_id") if relation.get("rel_type") == "m.thread" else None
        if not isinstance(thread, str) or not EVENT_ID.fullmatch(thread):
            thread = None
        reply = _object(relation.get("m.in_reply_to")).get("event_id")
        if not isinstance(reply, str) or not EVENT_ID.fullmatch(reply) or thread and relation.get("is_falling_back") is True:
            reply = None
        if reply and body.startswith("> ") and "\n\n" in body:
            quoted, _, remaining = body.partition("\n\n")
            if all(line.startswith("> ") for line in quoted.splitlines()):
                body = remaining
        display_name = _object(members.get(self.bot_user_id)).get("display_name")
        prefix, body = _address(body, self.bot_user_id, display_name if isinstance(display_name, str) else None)
        mentioned = _object(content.get("m.mentions")).get("user_ids")
        mention = prefix or isinstance(mentioned, list) and self.bot_user_id in mentioned
        if body.strip():
            sender_name = _object(members.get(sender)).get("display_name")
            await self.ingest(Incoming(space=label, channel=channel, message=event_id, user=sender, text=body,
                                       user_name=sender_name if isinstance(sender_name, str) else None,
                                       mention=mention, dm=dm, thread=thread, reply_to=reply))

    def record_message(self, msg: Incoming) -> None:
        self.core.store.x("INSERT OR REPLACE INTO matrix_message_threads(scope, room, event, thread, at) VALUES (?,?,?,?,?)",
                          (self._store_scope, msg.channel, msg.message, msg.thread, self.core.clock()))

    def _token(self) -> str:
        token = self.token()
        if not token or not self.token_re.fullmatch(token):
            raise BlockError("Connect a Matrix bot access token.")
        return token

    async def _is_encrypted(self, token: str, channel: str) -> bool:
        if self._room(channel).get("encrypted"):
            return True
        try:
            await self._api.request(token, "GET", f"rooms/{quote(channel, safe='')}/state/m.room.encryption")
        except MatrixError as exc:
            if exc.not_found:
                return False
            raise
        self._save_room(channel, encrypted=True)
        return True

    async def _private_dm(self, token: str, space: str, user: str, *, pending: bool = False) -> str | None:
        if not self.bot_user_id or user not in self.owners(self.spaces[space]):
            return None
        created = self._get(f"dm:{space}:{user}")
        expected = {self.bot_user_id, user}
        bound = self.core.store.q("SELECT room FROM matrix_rooms WHERE scope = ? AND inviter = ? AND direct = 1 AND encrypted = 0",
                                  (self._store_scope, user))
        rooms = [created, *self._direct.get(user, []), *(row["room"] for row in bound),
                 *(room for room, members in self._members.items() if members.keys() == expected)]
        for room in dict.fromkeys(rooms):
            if not room or self.space_for(room) != space:
                continue
            try:
                members = (await self._joined_members(token, room)).keys()
                if (members == expected or pending and room == created and members == {self.bot_user_id}) and not await self._is_encrypted(token, room):
                    return room
            except MatrixError as exc:
                if exc.status not in (403, 404):
                    raise
        return None

    async def open_dm(self, space: str, user: str) -> str | None:
        return await self._private_dm(self._token(), space, user)

    async def _encrypted_notice(self, token: str, label: str, channel: str, inviter: str | None) -> None:
        owners = self.owners(self.spaces[label])
        owner = inviter if inviter in owners else next(iter(sorted(owners)), None)
        if not owner:
            return
        try:
            room = await self._private_dm(token, label, owner, pending=True)
            if room is None:
                made = await self._api.request(token, "POST", "createRoom",
                                               json={"preset": "private_chat", "is_direct": True, "invite": [owner]})
                room = made.get("room_id")
                if not isinstance(room, str) or not ROOM_ID.fullmatch(room):
                    raise MatrixError()
                self._save_room(room, space=label, direct=True)
                self._save(f"dm:{label}:{owner}", room)
                if await self._is_encrypted(token, room):
                    return
            await self._send(token, room, "m.room.message", {"msgtype": "m.notice", "body": NOTICE},
                             txn=hashlib.sha256(f"encrypted:{channel}".encode()).hexdigest())
        except MatrixError as exc:
            if exc.status not in (400, 403, 404):
                raise
            log.warning("%s could not notify the Matrix owner", self.name)
        else:
            self._save_room(channel, notified=True)

    async def _send(self, token: str, channel: str, kind: str, content: dict[str, Any], *, txn: str | None = None) -> str:
        path = f"rooms/{quote(channel, safe='')}/send/{kind}/{txn or uuid4().hex}"
        sent = await self._api.request(token, "PUT", path, json=content)
        if not isinstance(event := sent.get("event_id"), str) or not EVENT_ID.fullmatch(event):
            raise MatrixError()
        return event

    async def _outbound(self, space: str, channel: str) -> str:
        if space not in self.spaces or not ROOM_ID.fullmatch(channel) or self.space_for(channel) != space:
            raise BlockError("Choose a Matrix room in this space.")
        token = self._token()
        if await self._is_encrypted(token, channel):
            raise BlockError(NOTICE)
        return token

    async def post(self, space: str, channel: str, text: str, *, root: str | None = None, reply_to: str | None = None,
                   persona: Persona | None = None) -> str | list[str]:
        if not text or any(not EVENT_ID.fullmatch(ref) for ref in (root, reply_to) if ref is not None):
            raise BlockError("Enter Matrix message text and valid event IDs.")
        token = await self._outbound(space, channel)
        if ref := reply_to or root:
            saved = self.core.store.one("SELECT thread FROM matrix_message_threads WHERE scope = ? AND room = ? AND event = ?",
                                        (self._store_scope, channel, ref))
            if saved is not None:
                root = saved["thread"]
                if root is None:
                    reply_to = ref
        sent = []
        for start in range(0, len(text), self.caps.max_text):
            content: dict[str, Any] = {"msgtype": "m.text", "body": text[start:start + self.caps.max_text]}
            if root:
                relation = {"rel_type": "m.thread", "event_id": root, "is_falling_back": True,
                            "m.in_reply_to": {"event_id": sent[-1] if sent else reply_to or root}}
                content["m.relates_to"] = relation
            elif reply_to and not sent:
                content["m.relates_to"] = {"m.in_reply_to": {"event_id": reply_to}}
            sent.append(await self._send(token, channel, "m.room.message", content))
        return sent[0] if len(sent) == 1 else sent

    async def edit(self, space: str, channel: str, message: str, text: str) -> str:
        if not EVENT_ID.fullmatch(message) or not text or len(text) > self.caps.max_text:
            raise BlockError("Enter a Matrix event ID and message text within the character limit.")
        token = await self._outbound(space, channel)
        fallback = f"* {text}" if len(text.encode()) <= 30000 else "* Message edited."
        return await self._send(token, channel, "m.room.message",
                                {"msgtype": "m.text", "body": fallback, "m.new_content": {"msgtype": "m.text", "body": text},
                                 "m.relates_to": {"rel_type": "m.replace", "event_id": message}})

    async def ack(self, msg: Incoming) -> None:
        token = await self._outbound(msg.space, msg.channel)
        await self._send(token, msg.channel, "m.reaction",
                         {"m.relates_to": {"rel_type": "m.annotation", "event_id": msg.message, "key": "👀"}},
                         txn=hashlib.sha256(f"ack:{msg.channel}:{msg.message}".encode()).hexdigest())

    async def typing(self, space: str, chat: str) -> None:
        if self.bot_user_id:
            token = await self._outbound(space, chat)
            path = f"rooms/{quote(chat, safe='')}/typing/{quote(self.bot_user_id, safe='')}"
            await self._api.request(token, "PUT", path, json={"typing": True, "timeout": TYPING_MS})

    async def _reply(self, call: Call, ref: str, text: str, final: bool = True) -> dict[str, Any]:
        if ":" not in ref:
            return await super()._reply(call, ref, text, final)
        space, _, rest = ref.partition(":")
        channel, sep, root = rest.partition(":$")
        if not space or not channel:
            raise BlockError("Use the Matrix reply reference from the event.")
        return await self._post(call, space, channel, text, f"${root}" if sep else "")
