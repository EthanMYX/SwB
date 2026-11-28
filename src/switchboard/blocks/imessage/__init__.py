"""Owner-only Messages transport through an opted-in Mac companion."""

from __future__ import annotations

import asyncio
import contextlib
import json
import math
import uuid
from typing import TYPE_CHECKING, Any, AsyncIterator

from mcp.server.mcpserver import Context
from mcp.server.mcpserver.exceptions import ToolError

from ...audit import iso
from ...auth import Principal
from ...chat import ChatBlock, Incoming, Persona, Space
from ...companion.state import CompanionError
from ...doc_links import doc_link
from ...imessage import AUTOMATION, FULL_DISK_ACCESS, HANDLE_RE, MAX_TEXT, normalize_handle, normalize_handles
from .. import Action, BlockError, Call, Manifest

try:
    from ...chat_routing import ChannelCaps
except ModuleNotFoundError as exc:
    if exc.name != "switchboard.chat_routing":
        raise
    from ...chat.caps import ChannelCaps

    _CORE_ROUTING = False
else:
    _CORE_ROUTING = True

if TYPE_CHECKING:
    from ...core import Switchboard

SPACE = "owner"
_WAIT_S = 5
_MAX_WAIT_S = 60
_LOOKUP_S = 840
_COMPANION_NEEDED = "Start SwB Companion with the iMessage capability on your Mac."
_HANDLES_NEEDED = "Which phone number or email address do you text from?"
_COMPANION_CHOICE = "Set the companion name or ID for this iMessage block."
_STATE_CURSOR = "imessage:cursor:"
_STATE_HANDLES = "imessage:handles"
_STATE_LAST = "imessage:last_message_at"
_STATE_TESTED = "imessage:tested"


class IMessageBlock(ChatBlock):
    platform = "imessage"
    connect_kinds = ("imessage",)
    manifest = Manifest(id="imessage", title="iMessage", kind="both", level_out="L3", level_in="events",
                        verbs={"reply": "reply"}, tools=("reply", "status"))
    id_re = HANDLE_RE
    caps = ChannelCaps(dm=True, groups=False, threads=False, mentions=False, native_commands=None, edit=False,
                       reactions=False, attachments_in=False, attachments_out=False, typing=False, persona=False,
                       owner_only=True, max_text=MAX_TEXT)

    def __init__(self, core: Switchboard, config: dict[str, Any]):
        where = f"blocks.{config.get('_name', self.platform)}"
        if any(key in config for key in ("spaces", "owner_ids", "token_env", "channel", "channels", "chats")):
            raise BlockError(f"{where} uses one owner space with handles")
        if any(isinstance(block, IMessageBlock) for block in core.blocks.values()):
            raise BlockError("Configure one iMessage block per SwB instance")
        try:
            handles = normalize_handles(config.get("handles", []))
        except ValueError as exc:
            raise BlockError(f"{where}.handles: {exc}") from None
        for key in ("companion", "project", "default_target"):
            value = config.get(key)
            if value is not None and (not isinstance(value, str) or not value.strip() or not value.isprintable()):
                raise BlockError(f"{where}.{key} must be a name")
        space = {key: config[key] for key in ("project", "default_target") if config.get(key)}
        super().__init__(core, {**config, "spaces": {SPACE: space}})
        self.companion = (config.get("companion") or "").strip()
        saved = self._state(_STATE_HANDLES)
        self.handles = normalize_handles(json.loads(saved)) if saved is not None else handles
        self._watch_task: asyncio.Task[None] | None = None
        self._running = False
        self._revision = 0
        self._settings_lock = asyncio.Lock()
        self._send_lock = asyncio.Lock()
        self._read_reason: str | None = None
        self._send_reason: str | None = None
        self._last_message_at = float(last) if (last := self._state(_STATE_LAST)) is not None else None
        self._tested = self._state(_STATE_TESTED) == "yes"
        self._reply_agents: dict[str, str] = {}

    def _state(self, key: str) -> str | None:
        row = self.core.store.one("SELECT value FROM block_state WHERE block = ? AND key = ?", (self.name, key))
        return row["value"] if row is not None else None

    def _save(self, key: str, value: str) -> None:
        self.core.store.x("INSERT OR REPLACE INTO block_state (block, key, value) VALUES (?, ?, ?)", (self.name, key, value))

    async def set_handles(self, raw: object) -> list[str]:
        try:
            handles = normalize_handles(raw)
        except ValueError as exc:
            raise BlockError(str(exc)) from None
        async with self._settings_lock:
            if frozenset(handles) != frozenset(self.handles):
                def save(db):
                    db.execute("DELETE FROM block_state WHERE block = ? AND (key LIKE ? OR key IN (?, ?))",
                               (self.name, _STATE_CURSOR + "%", _STATE_LAST, _STATE_TESTED))
                    db.execute("INSERT OR REPLACE INTO block_state (block, key, value) VALUES (?, ?, ?)",
                               (self.name, _STATE_HANDLES, json.dumps(handles)))
                self.core.store.tx(save)
                self.handles = handles
                self._revision += 1
                self._reply_agents.clear()
                self._last_message_at = None
                self._tested = False
                self._read_reason = self._send_reason = None
                if self._watch_task is not None:
                    self._watch_task.cancel()
                    await asyncio.gather(self._watch_task, return_exceptions=True)
                if self._running:
                    self._watch_task = asyncio.create_task(self._listen(), name=f"{self.name}-watch")
        return list(self.handles)

    def owners(self, space: Space) -> frozenset[str]:
        return frozenset(self.handles) if space.label == SPACE else frozenset()

    def _selection(self) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
        macs = [row for row in self.core.companions.list() if row.get("platform") in ("darwin", "macos")]
        if self.companion:
            exact = [row for row in macs if row["id"] == self.companion]
            macs = exact or [row for row in macs if row["name"] == self.companion]
        eligible = [row for row in macs if row["online"] and self.platform in row["capabilities"]]
        if len(eligible) == 1 and (not self.companion or len(macs) == 1):
            return eligible[0], macs
        return None, macs

    def connected(self) -> bool:
        return bool(self.handles and self._selection()[0] and not self._read_reason and not self._send_reason)

    def missing(self) -> list[str]:
        selected, macs = self._selection()
        if selected is None:
            ambiguous = len(macs) > 1 and (self.companion or sum(row["online"] and self.platform in row["capabilities"] for row in macs) > 1)
            return [_COMPANION_CHOICE if ambiguous else _COMPANION_NEEDED]
        if not self.handles:
            return [_HANDLES_NEEDED]
        return [reason for reason in (self._read_reason, self._send_reason) if reason]

    def problems(self) -> list[str]:
        return [f"{self.name}: {reason}" for reason in self.missing()]

    def setup(self) -> dict[str, Any]:
        companion, _ = self._selection()
        return {"companion_name": companion["name"] if companion else None, "handles": list(self.handles),
                "last_message_at": self._last_message_at, "default_target": self.spaces[SPACE].default_target}

    def page_rows(self) -> list[tuple[str, str, str, bool | None]]:
        info = self.setup()
        return [(self.title, info["companion_name"] or "", "Connected" if self.connected() else "Disconnected", self.connected()),
                ("Owner handles", ", ".join(self.handles), "", None),
                ("Last message", iso(self._last_message_at) or "", "", None)]

    async def connect_steps(self, kind: str, principal: Principal, project: str | None, choose: dict[str, Any] | None) -> dict[str, Any]:
        if not principal.is_unrestricted_owner:
            return {"done": [], "next": [{"by": "person", "do": "Ask the owner to set up iMessage from their own sign-in."}]}
        choose = choose or {}
        if set(choose) - {"handles"}:
            raise BlockError("Use choose.handles for the owner phone numbers or email addresses.")
        companion, macs = self._selection()
        if not macs:
            command = f"swb companion connect {self.core.base_url} --cap imessage --no-run"
            return {"done": [], "next": [{"by": "person", "do": f"Pair SwB Companion on your Mac with {command}. Follow the Companion guide.",
                                          "link": doc_link("companion", self.core.cfg.public_url)}]}
        if companion is None:
            reason = self.missing()[0]
            pending = next((row for row in macs if row["online"] and self.platform in row.get("pending_capabilities", [])), None)
            if reason == _COMPANION_CHOICE:
                step = {"by": "person", "do": reason}
            elif pending:
                step = {"by": "you", "do": "Grant iMessage on the paired Mac.", "call": {"tool": "companion_grant",
                        "arguments": {"companion": pending["id"], "capabilities": [self.platform]}}}
            elif any(self.platform in row["capabilities"] for row in macs):
                step = {"by": "person", "do": reason}
            else:
                command = f"swb companion connect {self.core.base_url} --cap imessage"
                step = {"by": "person", "do": f"Disconnect the existing pairing on the Mac. Run {command} on the Mac. "
                        "For the background app, add --no-run and follow the Companion guide.",
                        "link": doc_link("companion", self.core.cfg.public_url)}
            return {"done": ["SwB Companion is paired."], "next": [step]}
        done = ["SwB Companion is paired.", "The Mac has the iMessage capability."]
        if "handles" in choose:
            await self.set_handles(choose["handles"])
        if not self.handles:
            return {"done": done, "next": [{"by": "person", "do": _HANDLES_NEEDED},
                    {"by": "you", "do": "Call connect with the owner's phone numbers or email addresses in choose.handles.",
                     "call": {"tool": "connect", "arguments": {"what": "imessage", "choose": {"handles": ["<owner handle>"]}}}}]}
        done.append("Owner handles are saved.")
        try:
            status = await self.core.companions.invoke(companion["id"], self.platform, "status", {})
        except CompanionError:
            return {"done": done, "next": [{"by": "person", "do": _COMPANION_NEEDED}]}
        if status.get("ready") is not True:
            return {"done": done, "next": [{"by": "person", "do": FULL_DISK_ACCESS,
                                           "link": doc_link("setup/imessage", self.core.cfg.public_url)}]}
        done.append("SwB Companion can read Messages.")
        steps = []
        if not self._tested or self._send_reason:
            steps.append({"by": "person", "do": "Allow SwB Companion to control Messages when macOS asks on the first reply.",
                          "optional": not self._send_reason})
        if not self._tested or self._send_reason:
            steps.append({"by": "person", "do": "Text the Mac from your iPhone to test."})
        else:
            done.append("SwB received an iMessage from the owner.")
        return {"done": done, "next": steps}

    @contextlib.asynccontextmanager
    async def lifespan(self) -> AsyncIterator[None]:
        async with super().lifespan():
            self._running = bool(self.config.get("connect", True))
            if self._running:
                self._watch_task = asyncio.create_task(self._listen(), name=f"{self.name}-watch")
            try:
                yield
            finally:
                self._running = False
                if self._watch_task is not None:
                    self._watch_task.cancel()
                    await asyncio.gather(self._watch_task, return_exceptions=True)

    async def _listen(self) -> None:
        await self.core.updates.wait_until_live()
        delay = _WAIT_S
        while self.handles:
            companion, _ = self._selection()
            if companion is not None:
                cid = companion["id"]
                key = _STATE_CURSOR + cid
                after = int(self._state(key) or 0)
                revision = self._revision
                started = asyncio.get_running_loop().time()

                async def progress(data: dict[str, Any]) -> None:
                    nonlocal after
                    if revision != self._revision:
                        return
                    rowid = data.get("cursor") if set(data) == {"cursor"} else data.get("rowid")
                    if type(rowid) is not int or not after <= rowid < 2**63:
                        return
                    if "rowid" in data and rowid > after:
                        current, _ = self._selection()
                        if current is None or current["id"] != cid:
                            raise BlockError(_COMPANION_NEEDED)
                        await self._receive(data)
                    if revision == self._revision:
                        self._read_reason = None
                        if rowid > after:
                            self._save(key, str(rowid))
                            after = rowid

                try:
                    result = await self.core.companions.invoke(cid, self.platform, "watch", {
                        "after": after, "handles": list(self.handles), "max_s": _LOOKUP_S,
                    }, timeout_s=870, on_progress=progress)
                except CompanionError as exc:
                    self._read_reason = FULL_DISK_ACCESS if str(exc) == FULL_DISK_ACCESS else _COMPANION_NEEDED
                else:
                    await progress({"cursor": result.get("cursor")})
                    delay = _WAIT_S
                    elapsed = asyncio.get_running_loop().time() - started
                    if elapsed < 1:
                        await asyncio.sleep(1 - elapsed)
                    continue
            await asyncio.sleep(delay)
            delay = min(delay * 2, _MAX_WAIT_S)

    async def _receive(self, data: dict[str, Any]) -> None:
        handle = normalize_handle(data.get("handle"))
        guid, text, at = data.get("guid"), data.get("text"), data.get("date_unix")
        if handle is None or handle not in self.handles or not isinstance(guid, str) or not guid or not isinstance(text, str) or not text.strip():
            return
        revision = self._revision
        await self.ingest(Incoming(space=SPACE, channel=handle, user=handle, message=guid, text=text, dm=True))
        date = float(at) if type(at) in (int, float) and 0 < at < 253402300800 else self.core.clock()
        if revision == self._revision and math.isfinite(date) and (self._last_message_at is None or date > self._last_message_at):
            self._last_message_at = date
            self._save(_STATE_LAST, str(date))

    async def open_dm(self, space: str, user: str) -> str | None:
        return user if space == SPACE and user in self.handles else None

    def channel_shared(self, space: str, channel: str) -> bool:
        return False

    def _legacy_reply_text(self, handle: str, text: str, persona: Persona | None) -> str:
        if not _CORE_ROUTING and persona is not None and self._reply_agents.get(handle) != persona.id:
            return f"{persona.name}\n{text}"
        return text

    async def post(self, space: str, channel: str, text: str, *, root: str | None = None, reply_to: str | None = None,
                   persona: Persona | None = None) -> list[str]:
        handle = normalize_handle(channel)
        if space != SPACE or handle is None or handle not in self.handles:
            raise BlockError("iMessage replies go to the configured owner handles.")
        if not isinstance(text, str) or not text.strip() or "\0" in text:
            raise BlockError("Enter iMessage reply text.")
        async with self._send_lock:
            text = self._legacy_reply_text(handle, text, persona)
            companion, _ = self._selection()
            if companion is None:
                raise BlockError(_COMPANION_NEEDED)
            revision = self._revision
            ids = []
            for start in range(0, len(text), self.caps.max_text):
                if revision != self._revision or handle not in self.handles:
                    raise BlockError(_COMPANION_NEEDED)
                try:
                    result = await self.core.companions.invoke(companion["id"], self.platform, "send", {
                        "handle": handle, "text": text[start:start + self.caps.max_text],
                    }, timeout_s=35)
                except CompanionError as exc:
                    if str(exc) == AUTOMATION:
                        self._send_reason = AUTOMATION
                        raise BlockError(AUTOMATION) from None
                    raise BlockError("Messages could not send the reply.") from None
                if result.get("sent") is not True:
                    raise BlockError("Messages could not send the reply.")
                self._send_reason = None
                if not _CORE_ROUTING and persona is not None:
                    self._reply_agents[handle] = persona.id
                ids.append(uuid.uuid4().hex)
            if revision == self._revision and not self._tested and self._last_message_at is not None:
                self._save(_STATE_TESTED, "yes")
                self._tested = True
            return ids

    async def _reply(self, call: Call, ref: str, text: str) -> dict[str, Any]:
        handle = self.core.inbox.handle(ref.strip())
        if (call.principal.trust != "owner" or not handle or handle["destination"] != self.name or handle["owner"] != call.principal.source
                or not call.principal.allows_routing_scope(f"project:{handle['project']}" if handle["project"] else "general")):
            raise BlockError("Reply to an iMessage conversation from your own inbox.")
        meta = handle["meta"]
        if meta.get("space") != SPACE or meta.get("channel") not in self.handles:
            raise BlockError("Reply to an iMessage conversation with the configured owner.")
        target = next((t for t in self.targets_by_slug.values() if t["kind"] == "agent" and t["id"] == call.principal.source), None)
        persona = self.persona_for(target) or Persona(call.principal.source, call.principal.source)
        return await self.send_text(SPACE, meta["channel"], text, root=meta.get("root"), persona=persona)

    def actions(self) -> list[Action]:
        return [Action("reply", "Reply in iMessage", "Reply to the owner's direct message.", self._reply, capped=True),
                Action("status", "iMessage status", "Connection and owner setup.", self._spaces, read_only=True)]

    def routes(self) -> list[Any]:
        return []

    def mcp_tools(self, mcp: Any, kit: Any) -> None:
        async def reply(ctx: Context, ref: str, text: str) -> dict[str, Any]:
            try:
                return await self.core.invoke(kit.who(ctx), self.name, self.action("reply"), {"ref": ref, "text": text})
            except BlockError as exc:
                raise ToolError(str(exc)) from None

        async def status(ctx: Context) -> dict[str, Any]:
            return self.status_for(kit.who(ctx))

        mcp.tool(name=f"{self.name}_reply", title="Reply in iMessage", description="Reply to an iMessage inbox conversation.",
                 annotations=kit.SEND)(reply)
        mcp.tool(name=f"{self.name}_status", title="iMessage status", description="Check the iMessage connection.",
                 annotations=kit.READ)(status)
