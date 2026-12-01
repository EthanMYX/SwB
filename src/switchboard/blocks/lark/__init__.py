"""Feishu / Lark request URL callbacks and bot messages."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import hashlib
import hmac
import json
import logging
import re
from collections import OrderedDict
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from ...chat import RETENTION_S, ChatBlock, Incoming, Persona
from ...chat_routing import ChannelCaps
from ...chat_setup import main_setup_step
from .. import BlockError, Manifest
from .api import HOSTS, MESSAGES, LarkAPI, LarkError, text_payload

if TYPE_CHECKING:
    from ...auth import Principal
    from ...core import Switchboard

log = logging.getLogger(__name__)
TITLE = "Feishu / Lark"
APP_ID = re.compile(r"cli_[A-Za-z0-9]{1,120}")
OPEN_ID = re.compile(r"ou_[A-Za-z0-9]{1,128}")
CHAT_ID = re.compile(r"oc_[A-Za-z0-9]{1,128}")
MESSAGE_ID = re.compile(r"om_[A-Za-z0-9]{1,128}")
THREAD_ID = re.compile(r"omt_[A-Za-z0-9]{1,128}")
MENTION_KEY = re.compile(r"@_user_[0-9]+")
MAX_AGE = 300
SEEN_LIMIT = 4096
CREDENTIALS = "credentials"
SCHEMA = """
CREATE TABLE IF NOT EXISTS lark_threads (
    block TEXT NOT NULL, chat TEXT NOT NULL, root TEXT NOT NULL, thread TEXT, at REAL NOT NULL,
    PRIMARY KEY (block, chat, root)
);
CREATE INDEX IF NOT EXISTS lark_thread_ids ON lark_threads(block, chat, thread);
"""


@dataclass(frozen=True, repr=False)
class Credentials:
    app_id: str
    app_secret: str
    verification_token: str
    encrypt_key: str

    @classmethod
    def parse(cls, data: Any) -> Credentials:
        names = cls.__dataclass_fields__
        if not isinstance(data, dict) or data.keys() != names.keys() or any(
            not isinstance(v, str) or not 1 <= len(v) <= 512 or not v.isprintable() or not v.strip() for v in data.values()
        ) or not APP_ID.fullmatch(data["app_id"]):
            raise BlockError("Enter all four Feishu / Lark credentials.")
        return cls(**data)


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _id(value: Any, pattern: re.Pattern[str]) -> str | None:
    return value if isinstance(value, str) and pattern.fullmatch(value) else None


def _token_matches(value: Any, expected: str) -> bool:
    return isinstance(value, str) and hmac.compare_digest(value.encode("utf-8", "surrogatepass"), expected.encode())


def _decrypt(encrypted: str, key: str) -> dict[str, Any]:
    raw = base64.b64decode(encrypted, validate=True)
    if len(raw) < 32 or len(raw) % 16:
        raise ValueError("invalid encrypted event")
    decryptor = Cipher(algorithms.AES(hashlib.sha256(key.encode()).digest()), modes.CBC(raw[:16])).decryptor()
    decrypted = decryptor.update(raw[16:]) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    return _as_dict(json.loads(unpadder.update(decrypted) + unpadder.finalize()))


def _message_text(message: dict[str, Any]) -> str:
    raw = message.get("content")
    if not isinstance(raw, str):
        return ""
    try:
        content = _as_dict(json.loads(raw))
    except (ValueError, RecursionError):
        return ""
    if message.get("message_type") == "text":
        text = content.get("text")
        return text if isinstance(text, str) else ""
    if message.get("message_type") != "post":
        return ""
    if "content" not in content:
        content = next((v for v in content.values() if isinstance(v, dict) and isinstance(v.get("content"), list)), {})
    title, rows = content.get("title"), content.get("content")
    lines = [title] if isinstance(title, str) else []
    for row in rows if isinstance(rows, list) else ():
        if isinstance(row, list):
            lines.append("".join(part["text"] for part in map(_as_dict, row)
                                 if part.get("tag") in ("text", "a") and isinstance(part.get("text"), str)))
    return "\n".join(line for line in lines if line)


class LarkBlock(ChatBlock):
    platform = "lark"
    connect_kinds = ("lark",)
    provision_description = "Owner only. Open the Feishu / Lark credential form in the owner console."
    manifest = Manifest(id="lark", title=TITLE, level_out="L3", level_in="events",
                        verbs={"reply": "reply"}, tools=("post", "status", "provision"),
                        secrets=("LARK_APP_ID", "LARK_APP_SECRET", "LARK_VERIFICATION_TOKEN", "LARK_ENCRYPT_KEY"),
                        network=tuple(HOSTS.values()))
    caps = ChannelCaps(dm=True, groups=True, threads=True, mentions=True, native_commands=None, edit=True, reactions=True,
                       attachments_in=False, attachments_out=False, typing=False, persona=False, owner_only=False, max_text=4000)
    id_re = re.compile(r"(?:oc_|ou_|omt_)[A-Za-z0-9]{1,128}\Z")

    def __init__(self, core: Switchboard, config: dict[str, Any]):
        name = config.get("_name", self.platform)
        spaces = config.get("spaces", {"default": {}})
        if not isinstance(spaces, dict) or any(not isinstance(raw, dict) for raw in spaces.values()):
            raise BlockError(f"blocks.{name}.spaces must map labels to space settings")
        defaults = {key: config[key] for key in ("project", "default_target") if key in config}
        raw_spaces = {label: {**defaults, **raw} for label, raw in (spaces or {"default": {}}).items()}
        config = {**config, "spaces": raw_spaces}
        super().__init__(core, config)
        domain = config.get("domain", "lark")
        if not isinstance(domain, str) or domain not in HOSTS:
            raise BlockError(f"blocks.{self.name}.domain must be feishu or lark")
        self.domain = domain
        if any(not OPEN_ID.fullmatch(user) for space in self.spaces.values()
               for user in (*space.owner_ids, *space.known, *space.command_senders)):
            raise BlockError(f"blocks.{self.name}.spaces require open IDs for owner_ids, known and command_senders")
        self.dm_space = config.get("dm_space", next(iter(self.spaces)))
        if not isinstance(self.dm_space, str) or self.dm_space not in self.spaces:
            raise BlockError(f"blocks.{self.name}.dm_space must name a configured space")
        self.group_spaces: dict[str, str] = {}
        for label, raw in raw_spaces.items():
            chats = raw.get("chats", [])
            if not isinstance(chats, list) or any(not _id(chat, CHAT_ID) for chat in chats):
                raise BlockError(f"blocks.{self.name}.spaces.{label}.chats must contain chat IDs")
            for chat in {*chats, *(c for c in self.spaces[label].listen if CHAT_ID.fullmatch(c))}:
                if chat in self.group_spaces:
                    raise BlockError(f"blocks.{self.name}.spaces assign a chat more than once")
                self.group_spaces[chat] = label
        self._fallback_group = next(iter(self.spaces)) if len(self.spaces) == 1 and not self.group_spaces else None
        self._api = LarkAPI(domain, config.get("transport"))
        self._credentials = None
        with contextlib.suppress(BlockError, ValueError, RecursionError):
            self._credentials = Credentials.parse(json.loads(self.claims.get(CREDENTIALS) or "null"))
        self._bot: tuple[str, str | None] | None = None
        self._identity_lock = asyncio.Lock()
        self._seen: OrderedDict[str, None] = OrderedDict()
        self._chats: OrderedDict[str, dict[str, str]] = OrderedDict()
        self._events: asyncio.Queue[tuple[Credentials, str, dict[str, Any]]] = asyncio.Queue(256)
        core.store.db.executescript(SCHEMA)
        core.store.x("DELETE FROM lark_threads WHERE block = ? AND at < ?", (self.name, core.clock() - RETENTION_S))
        self._verified = self._credentials is not None and core.store.one(
            "SELECT 1 FROM block_state WHERE block = ? AND key = 'request_verified'", (self.name,)
        ) is not None

    @property
    def console_url(self) -> str:
        select = f"?block={self.name}" if self.name != self.platform else ""
        return f"{self.core.base_url.rstrip('/')}/connections/lark{select}"

    @property
    def request_url(self) -> str:
        return f"{self.core.base_url.rstrip('/')}/lark/{self.name}/events"

    def connected(self) -> bool:
        return self._verified and self._bot is not None

    def missing(self) -> list[str]:
        if self._credentials is None:
            return ["Save the Feishu / Lark credentials in the owner console."]
        if not self._verified:
            return ["Save the Request URL in Events & Callbacks on the Open Platform."]
        if self._bot is None:
            return ["Publish the app version. Then send a direct message to the bot."]
        return [f"Add the confirmed open ID to blocks.{self.name}.spaces.{space.label}.owner_ids. Restart SwB."
                for space in self.spaces.values() if not self.owners(space)]

    def setup(self) -> dict[str, Any]:
        return {"domain": self.domain, "request_url": self.request_url, "credentials_saved": self._credentials is not None,
                "request_verified": self._verified, "bot_name": self._bot[1] if self._bot else None,
                "seen_chats": list(reversed(self._chats.values())),
                "owner_ids": sorted({owner for space in self.spaces.values() for owner in self.owners(space)})}

    def claim_link(self, actor: str) -> dict[str, Any]:
        return {"link": self.console_url, "next": "Open the owner console to save the app credentials."}

    async def connect_steps(self, kind: str, principal: Principal, project: str | None, choose: dict[str, Any] | None) -> dict[str, Any]:
        if not principal.is_unrestricted_owner:
            return {"done": [], "next": [{"by": "person", "do": f"Run connect for {TITLE} from the owner's sign-in."}]}
        if self._credentials is None:
            return {"done": [], "next": [{"by": "person", "do": self.missing()[0], "link": self.console_url}]}
        done = ["Saved the app credentials."]
        if not self._verified:
            return {"done": done, "next": [{"by": "person", "do": self.missing()[0], "link": self.console_url}],
                    "request_url": self.request_url}
        done.append("Verified the Request URL.")
        if self._bot is None:
            await self._load_bot(self._credentials)
        if not self.connected():
            return {"done": done, "next": [{"by": "person", "do": self.missing()[0]}]}
        done.append(f"Connected the {TITLE} bot.")
        groups = [chat["id"] for chat in reversed(self._chats.values()) if chat.get("type") == "group" and chat["id"] not in self.group_spaces]
        if groups and self._fallback_group is None:
            label = "group-" + re.sub(r"[^a-z0-9]+", "-", groups[0].lower()).strip("-")[:30]
            space = {"chats": [groups[0]], **({"project": project} if project else {})}
            approval = self.core.registrations.request(principal, block=self.name, kind="space", label=f"the {TITLE} group {groups[0]}",
                                                       target={"settings": {"spaces": {label: space}}})
            return {"done": done, "next": [approval], "setup": self.setup()}
        unowned = [space for space in self.spaces.values() if not self.owners(space)]
        owners = [chat["user_id"] for chat in reversed(self._chats.values()) if chat.get("user_id")]
        steps = [{"by": "you", "do": step} for step in self.missing() if ".owner_ids" not in step]
        for space in unowned:
            if owners:
                steps.append(self.core.registrations.request(principal, block=self.name, kind="owner", label=f"{owners[0]} as the owner of {space.label}",
                                                             target={"settings": {"spaces": {space.label: {"owner_ids": [owners[0]]}}}}))
            else:
                steps.append({"by": "person", "do": "Send a direct message to the bot. Then call connect again."})
        if not steps:
            steps.extend(await main_setup_step(self.core, principal, self, project, choose))
        return {"done": done, "next": steps, "setup": self.setup()}

    def save_credentials(self, data: Any, actor: str) -> None:
        credentials = Credentials.parse(data)
        if credentials == self._credentials:
            return

        def save(db: Any) -> None:
            self.claims.put(CREDENTIALS, json.dumps(asdict(credentials)), actor)
            db.execute("DELETE FROM block_state WHERE block = ? AND key = 'request_verified'", (self.name,))
            if self._credentials is not None and self._credentials.app_id != credentials.app_id:
                db.execute("DELETE FROM block_state WHERE block = ? AND key LIKE 'owner_dm:%'", (self.name,))

        self.core.store.tx(save)
        self._credentials, self._verified, self._bot = credentials, False, None
        self._seen.clear()
        self._chats.clear()
        self.core.audit.record(origin="http", source=actor, client="console", destination=self.name, action="secret_claim",
                               target=CREDENTIALS, outcome="ok")

    async def _load_bot(self, credentials: Credentials) -> None:
        async with self._identity_lock:
            if self._bot is not None or credentials is not self._credentials:
                return
            try:
                result = await self._api.call(credentials.app_id, credentials.app_secret, "GET", "/open-apis/bot/v3/info")
            except LarkError:
                return
            bot = _as_dict(result.get("bot"))
            if credentials is self._credentials and (open_id := _id(bot.get("open_id"), OPEN_ID)):
                name = bot.get("app_name")
                self._bot = (open_id, name if isinstance(name, str) else None)

    async def start(self) -> None:
        self.core.spawn(self._event_worker(), name=f"{self.name}-events")
        if self._credentials is not None and self._verified:
            self.core.spawn(self._load_bot(self._credentials), name=f"{self.name}-identity")

    async def aclose(self) -> None:
        await self._api.aclose()

    async def refresh(self) -> None:
        await super().refresh()
        self.core.store.x("DELETE FROM lark_threads WHERE block = ? AND at < ?", (self.name, self.core.clock() - RETENTION_S))

    def routes(self) -> list[Route]:
        return [Route(f"/lark/{self.name}/events", self._callback, methods=["POST"])]

    async def _callback(self, request: Request) -> Response:
        credentials = self._credentials
        if credentials is None:
            return Response(status_code=503)
        body = await request.body()
        timestamp = request.headers.get("X-Lark-Request-Timestamp", "")
        nonce = request.headers.get("X-Lark-Request-Nonce", "")
        signature = request.headers.get("X-Lark-Signature", "")
        if timestamp and (not re.fullmatch(r"[0-9]{1,16}", timestamp) or abs(self.core.clock() - int(timestamp)) > MAX_AGE):
            return Response(status_code=403)
        if signature:
            if not timestamp or not nonce or not re.fullmatch(r"[a-f0-9]{64}", signature):
                return Response(status_code=403)
            expected = hashlib.sha256((timestamp + nonce + credentials.encrypt_key).encode() + body).hexdigest()
            if not hmac.compare_digest(expected, signature):
                return Response(status_code=403)
        try:
            event = _as_dict(json.loads(body))
            encrypted = event.get("encrypt")
            if isinstance(encrypted, str):
                event = _decrypt(encrypted, credentials.encrypt_key)
        except (ValueError, UnicodeError, RecursionError):
            return Response(status_code=403)
        if credentials is not self._credentials:
            return Response(status_code=403)
        if event.get("type") == "url_verification":
            challenge = event.get("challenge")
            if not isinstance(challenge, str) or not challenge or not _token_matches(event.get("token"), credentials.verification_token):
                return Response(status_code=403)
            self._mark_verified(credentials)
            return JSONResponse({"challenge": challenge})

        header = _as_dict(event.get("header"))
        if not signature or not isinstance(encrypted, str) or not _token_matches(header.get("token"), credentials.verification_token):
            return Response(status_code=403)
        if event.get("schema") != "2.0" or header.get("event_type") != "im.message.receive_v1":
            return Response(status_code=200)
        if "app_id" in header and header["app_id"] != credentials.app_id:
            return Response(status_code=403)
        event_id = header.get("event_id")
        if not isinstance(event_id, str) or not 1 <= len(event_id) <= 128:
            return Response(status_code=400)
        if event_id not in self._seen:
            try:
                self._events.put_nowait((credentials, event_id, _as_dict(event.get("event"))))
            except asyncio.QueueFull:
                return Response(status_code=503)
            self._seen[event_id] = None
            if len(self._seen) > SEEN_LIMIT:
                self._seen.popitem(last=False)
        self._mark_verified(credentials)
        return Response(status_code=200)

    def _mark_verified(self, credentials: Credentials) -> None:
        if not self._verified:
            self.core.store.x("INSERT OR IGNORE INTO block_state(block, key, value) VALUES (?, 'request_verified', '1')", (self.name,))
            self._verified = True
            self.core.spawn(self._load_bot(credentials), name=f"{self.name}-identity")

    async def _event_worker(self) -> None:
        while True:
            credentials, event_id, event = await self._events.get()
            try:
                if credentials is self._credentials:
                    await self._receive(event, credentials)
            except Exception:
                if credentials is self._credentials:
                    self._seen.pop(event_id, None)
                log.warning("%s event processing failed", self.name)
            finally:
                self._events.task_done()

    async def _receive(self, event: dict[str, Any], credentials: Credentials) -> None:
        sender, message = _as_dict(event.get("sender")), _as_dict(event.get("message"))
        user = _id(_as_dict(sender.get("sender_id")).get("open_id"), OPEN_ID)
        chat, mid = _id(message.get("chat_id"), CHAT_ID), _id(message.get("message_id"), MESSAGE_ID)
        chat_type = message.get("chat_type")
        if not user or not chat or not mid or sender.get("sender_type") != "user" or chat_type not in ("p2p", "group"):
            return
        dm = chat_type == "p2p"
        self._chats[chat] = {"id": chat, "type": chat_type, **({"user_id": user} if dm else {})}
        self._chats.move_to_end(chat)
        if len(self._chats) > 32:
            self._chats.popitem(last=False)
        space = self.dm_space if dm else self.group_spaces.get(chat, self._fallback_group)
        if space is None:
            return
        text = _message_text(message)
        mentions = message.get("mentions")
        if self._bot is None:
            await self._load_bot(credentials)
        if credentials is not self._credentials:
            return
        if dm and any(user in self.owners(candidate) for candidate in self.spaces.values()):
            self.core.store.x("INSERT OR REPLACE INTO block_state(block, key, value) VALUES (?,?,?)",
                              (self.name, f"owner_dm:{user}", chat))
        bot_id = self._bot[0] if self._bot else None
        keys = {key for mention in map(_as_dict, mentions if isinstance(mentions, list) else ())
                if bot_id and _as_dict(mention.get("id")).get("open_id") == bot_id
                and (key := _id(mention.get("key"), MENTION_KEY))}
        mention = bool(keys)
        text = MENTION_KEY.sub(lambda match: "" if match[0] in keys else match[0], text).strip()
        if not text:
            return
        parent = _id(message.get("parent_id"), MESSAGE_ID)
        root = _id(message.get("root_id"), MESSAGE_ID)
        thread_id = _id(message.get("thread_id"), THREAD_ID)
        if thread_id:
            known = None if root else self.core.store.one("SELECT root FROM lark_threads WHERE block = ? AND chat = ? AND thread = ?",
                                                          (self.name, chat, thread_id))
            thread = root or (known["root"] if known else None) or parent or mid
        else:
            thread = root if parent is None else None
        if thread:
            self.core.store.x(
                "INSERT INTO lark_threads(block, chat, root, thread, at) VALUES (?,?,?,?,?) "
                "ON CONFLICT(block, chat, root) DO UPDATE SET thread = COALESCE(excluded.thread, thread), at = excluded.at",
                (self.name, chat, thread, thread_id, self.core.clock()),
            )
        await self.ingest(Incoming(space=space, channel=chat, message=mid, user=user, text=text, mention=mention,
                                   dm=dm, thread=thread, reply_to=parent))

    async def _call(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        credentials = self._credentials
        if credentials is None:
            raise BlockError("Save the Feishu / Lark credentials in the owner console.")
        return await self._api.call(credentials.app_id, credentials.app_secret, method, path, **kwargs)

    async def post(self, space: str, channel: str, text: str, *, root: str | None = None, reply_to: str | None = None,
                   persona: Persona | None = None) -> str | list[str]:
        if space not in self.spaces or not CHAT_ID.fullmatch(channel):
            raise BlockError("Choose a Feishu / Lark space and chat ID.")
        if not text.strip():
            raise BlockError("Text is empty.")
        thread = self.core.store.one("SELECT root FROM lark_threads WHERE block = ? AND chat = ? AND (root = ? OR thread = ?)",
                                     (self.name, channel, root, root)) if root else None
        target = reply_to or (thread["root"] if thread else root)
        if target and not MESSAGE_ID.fullmatch(target):
            raise BlockError("Use a Feishu / Lark message ID or a known thread.")
        if target and (thread is None or target != thread["root"]):
            args = (self.name, space, channel, target)
            known = self.core.store.one(
                "SELECT 1 FROM chat_events WHERE block = ? AND space = ? AND channel = ? AND message = ? "
                "UNION ALL SELECT 1 FROM chat_sent WHERE block = ? AND space = ? AND channel = ? AND message = ? LIMIT 1",
                (*args, *args),
            )
            if not known:
                info = await self._call("GET", f"{MESSAGES}/{target}")
                items = _as_dict(info.get("data")).get("items")
                if not isinstance(items, list) or not any(_as_dict(item).get("message_id") == target and
                                                         _as_dict(item).get("chat_id") == channel for item in items):
                    raise BlockError("Choose a message in this Feishu / Lark chat.")
        ids = []
        for i in range(0, len(text), self.caps.max_text):
            payload: dict[str, Any] = text_payload(text[i:i + self.caps.max_text])
            if target:
                result = await self._call("POST", f"{MESSAGES}/{target}/reply", json={**payload, "reply_in_thread": thread is not None})
            else:
                result = await self._call("POST", MESSAGES, params={"receive_id_type": "chat_id"}, json={**payload, "receive_id": channel})
            message = _id(_as_dict(result.get("data")).get("message_id"), MESSAGE_ID)
            if message is None:
                raise LarkError("missing sent message ID")
            ids.append(message)
        return ids if len(ids) > 1 else ids[0]

    async def edit(self, message: str, text: str) -> None:
        if not MESSAGE_ID.fullmatch(message) or not text.strip() or len(text) > self.caps.max_text:
            raise BlockError("Use a Feishu / Lark message ID and text of up to 4000 characters.")
        await self._call("PUT", f"{MESSAGES}/{message}", json=text_payload(text))

    async def ack(self, msg: Incoming) -> None:
        if MESSAGE_ID.fullmatch(msg.message):
            await self._call("POST", f"{MESSAGES}/{msg.message}/reactions", json={"reaction_type": {"emoji_type": "OK"}})

    async def open_dm(self, space: str, user: str) -> str | None:
        row = self.core.store.one("SELECT value FROM block_state WHERE block = ? AND key = ?", (self.name, f"owner_dm:{user}"))
        return row["value"] if row else None
