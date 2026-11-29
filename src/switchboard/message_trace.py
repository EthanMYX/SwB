from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from .audit import CONVERSATION_RE, iso
from .delivery_health import WAKE_REASONS, push_receipts, stuck_handles
from .refusals import OWNER_NOTE_REQUIRED
from .routes import route_audit_name

if TYPE_CHECKING:
    from .core import Switchboard

TRACE_LIMIT = 100
DELIVERY_ACTIONS = frozenset({"send", "agent_send", "delegate", "reply", "post", "owner_delivery", "listen_note", "webhook"})
ROUTE_LEVELS = ("agent+project", "project", "agent", "global", "explicit")
DELIVERY_REFUSALS = frozenset({
    "Local session is offline.",
    "Agent is waiting on a prompt.",
    "No agent mailbox matches this session.",
    "The session's agent changed.",
    "No route is set for Capy. Set a route or pass a target.",
    "No such target.",
})


def message_trace(core: Switchboard, conversation: str) -> dict[str, Any]:
    from .blocks.mcp.policy import REFUSAL_DETAILS

    if not CONVERSATION_RE.fullmatch(conversation):
        raise ValueError("Choose a conversation handle that starts with h_.")
    rows, cursor = core.audit.page(actions=(), origin=None, outcome=None, limit=TRACE_LIMIT, cursor=None,
                                   conversation=conversation)
    handle = core.inbox.handle(conversation)
    if handle is None and not rows:
        raise ValueError("Choose a conversation from send or inbox.")

    route = None
    if handle is not None:
        block = handle["destination"]
        route = {"block": block, "to": route_audit_name(handle["target"])}
        recorded = handle["meta"].get("trace_route")
        if isinstance(recorded, dict):
            if recorded.get("level") in ROUTE_LEVELS:
                route["level"] = recorded["level"]
            if isinstance(destination := recorded.get("block"), str) and (
                destination in core.route_destinations() or destination in core.blocks
            ):
                route["block"] = destination
            if type(recorded.get("id")) is int:
                route["id"] = recorded["id"]
            if isinstance(checked := recorded.get("checked"), list) and all(level in ROUTE_LEVELS for level in checked):
                route["checked"] = checked
        elif block != "mailbox":
            source, project = handle["owner"], handle["project"]
            level = handle["meta"].get("route")
            if level in ROUTE_LEVELS:
                route["level"] = level
            if block in core.route_destinations():
                current = core.explain_route(source, project, block)
                if current["route"] and current["to"] == route["to"] and current["route"]["level"] == level:
                    route["current_match"] = {"id": current["route"]["id"], "checked": current["checked"]}
        if block != "mailbox" and handle["ref"] != conversation:
            legacy = core.store.q(
                """SELECT * FROM audit WHERE conversation IS NULL AND destination = ? AND ref = ?
                   AND source = ? AND at >= ? AND (SELECT COUNT(*) FROM handles
                   WHERE destination = ? AND ref = ? AND owner = ?) = 1 ORDER BY at DESC, id DESC LIMIT ?""",
                (block, handle["ref"], handle["owner"], handle["created_at"], block, handle["ref"], handle["owner"], TRACE_LIMIT + 1),
            )
            by_id = {row["id"]: row for row in (*rows, *legacy)}
            rows = sorted(by_id.values(), key=lambda row: (row["at"], row["id"]), reverse=True)

    events, delivery, refusals = [], {}, []
    for row in reversed(rows[:TRACE_LIMIT]):
        block, action, outcome, detail = (row[key] for key in ("destination", "action", "outcome", "detail"))
        event = {"at": iso(row["at"]), "block": block, "action": action, "outcome": outcome}
        if outcome == "refused":
            if detail in REFUSAL_DETAILS or detail in DELIVERY_REFUSALS or detail == OWNER_NOTE_REQUIRED:
                reason = detail
            elif detail and re.fullmatch(r"daily cap reached \(\d+/\d+\)|paused at \d+ turns", detail):
                reason = detail
            else:
                reason = "Check the destination settings and the sender's access."
            event["reason"] = reason
            if reason not in refusals:
                refusals.append(reason)
        events.append(event)
        if action in DELIVERY_ACTIONS:
            delivery[block] = outcome
    health: dict[str, Any] = {}
    if handle is not None and handle["destination"] == "mailbox":
        state = handle["state"]
        wake = "fired" if state.get("routine") is not None else state.get("routine_wake")
        if wake in ("pending", "fired", "failed", "ambiguous", "skipped"):
            health["routine_wake"] = {"status": wake}
            if type(at := state.get("routine_wake_at")) in (int, float):
                health["routine_wake"]["at"] = iso(at)
            if isinstance(target := state.get("routine_wake_target"), str) and re.fullmatch(r"[a-z0-9_-]+:routine:[a-z0-9_-]+", target):
                health["routine_wake"]["target"] = target
            if isinstance(reason := state.get("routine_wake_reason"), str) and reason in WAKE_REASONS:
                health["routine_wake"]["reason"] = reason
        if pending := stuck_handles(core, handle=conversation):
            health["stuck"] = pending[0]
        if receipts := push_receipts(core, conversation):
            health["push_receipts"] = receipts
    return {"conversation": conversation, "route": route, "delivery": delivery, "refusals": refusals,
            "events": events, "more_events": cursor is not None or len(rows) > TRACE_LIMIT, **health}
