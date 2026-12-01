"""Live inbox push for MCP clients: a private resource URI per mailbox that `subscriptions/listen` streams watch."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import secrets
from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ResourceError
from mcp.server.subscriptions import InMemorySubscriptionBus, ResourceUpdated

if TYPE_CHECKING:
    from ...auth import Principal
    from ...core import Switchboard

PREFIX = "swb://inbox/"


class InboxPush:
    def __init__(self, core: Switchboard):
        self.core = core
        self.bus = InMemorySubscriptionBus()
        self._key = secrets.token_bytes(32)
        self._tasks: set[asyncio.Task[None]] = set()

    def uri(self, mailbox: str) -> str:
        return PREFIX + hmac.new(self._key, mailbox.encode(), hashlib.sha256).hexdigest()[:32]

    def start(self) -> None:
        self.core.inbox.listeners.append(self.item_added)

    def item_added(self, mailbox: str, item: int, conversation: str, kind: str, data: dict[str, Any], at: float) -> None:
        sender = data.get("from")
        if isinstance(sender, dict) and sender.get("agent") == mailbox:
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = loop.create_task(self.bus.publish(ResourceUpdated(uri=self.uri(mailbox))))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def register(self, mcp: MCPServer, who: Callable[[Context], Principal]) -> None:
        @mcp.resource(PREFIX + "{token}", name="inbox", title="SwB inbox", mime_type="application/json",
                      description="Read swb://inbox/me for your private inbox URI. Listen to that URI with subscriptions/listen. "
                                  "SwB sends notifications/resources/updated when a message arrives. Then call inbox.")
        def read_inbox(token: str, ctx: Context) -> str:
            p = who(ctx)
            uri = self.uri(p.source)
            if token != "me" and not hmac.compare_digest(PREFIX + token, uri):
                raise ResourceError("Read swb://inbox/me for your inbox URI.")
            return json.dumps({"uri": uri, "mailbox": p.source, "next": "Call inbox to read new messages."})
