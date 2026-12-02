from __future__ import annotations

import sqlite3
from typing import TYPE_CHECKING, Any

from .config import KEY_ENV_PREFIX
from .connect import AGENT_RE, RESERVED, ConnectError
from .refusals import OWNER_REQUIRED, PolicyRefusal

if TYPE_CHECKING:
    from .auth import Principal
    from .core import Switchboard

NAME_COLUMNS = {
    "agent_keys": ("agent",),
    "connect_codes": ("agent",),
    "routes": ("agent",),
    "handles": ("owner",),
    "inbox": ("owner",),
    "inbox_cursors": ("owner",),
    "owner_activity": ("agent",),
    "alias_use": ("agent",),
    "routines": ("agent",),
    "hook_wakes": ("agent",),
    "mcp_event_subscriptions": ("source", "mailbox"),
    "mcp_event_verifications": ("source",),
}
SCOPE_TABLES = ("memories", "memory_revisions", "paired_memory_grants")
TARGET_TABLES = ("handles", "space_modes", "watch_events", "chat_threads", "chat_relays", "webhooks")
SENDER_COLUMNS = (("handles", "meta"), ("inbox", "data"), ("owner_delivery_pending", "data"))


def rename_agent(core: Switchboard, principal: Principal, old: str, new: str) -> dict[str, Any]:
    console_owner = (principal.kind == "owner_session" and principal.trust == "owner"
                     and principal.scopes is None and principal.tools is None and principal.targets is None)
    if not (principal.is_unrestricted_owner or console_owner):
        raise PolicyRefusal(OWNER_REQUIRED)
    old, new = old.strip().lower(), new.strip().lower()
    if old in {key.name for key in core.cfg.static_keys}:
        variable = KEY_ENV_PREFIX + old.replace("-", "_").upper()
        raise ConnectError(f"Rename the {variable} environment variable to change this agent name.")
    if any(not AGENT_RE.fullmatch(name) or name in RESERVED or name == "owner" for name in (old, new)):
        raise ConnectError("Use agent names with up to 40 letters, digits and dashes. Start each name with a letter or digit.")
    cfg = core.cfg
    old_scope, new_scope = f"agent:{old}", f"agent:{new}"
    if old == new:
        raise ConnectError("This agent name is in use. Choose a different name.")
    if old in cfg.source_names.values() or any(cfg.inbox_keys.get(key.name) == old for key in cfg.static_keys):
        raise ConnectError("Choose a paired agent with a separate name from the sign-in settings.")
    if any((route.get("match") or {}).get("agent") == old for route in cfg.routes):
        raise ConnectError("This agent has routes that the server owner set. Keep this name, or pair a new agent under the new name.")
    for limits in (cfg.key_scopes, cfg.key_tools, cfg.key_targets):
        original = limits.get(old)
        expected = None if original is None else tuple(new_scope if value == old_scope else value for value in original)
        if limits.get(new) != expected:
            raise ConnectError("This agent has access rules that the server owner set. Keep this name, or pair a new agent under the new name.")
    resources = [(f"target:{old}", f"target:{new}"), (f"target:{old_scope}", f"target:{new_scope}"),
                 (f"memory:{old_scope}", f"memory:{new_scope}")]

    def run(db: sqlite3.Connection) -> int:
        tables = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        if (new in core.known_agents() or new in core.blocks or new in core._on_demand
                or any(core.visibility.explicit(after) is not None for _, after in resources)):
            raise ConnectError("This agent name is in use. Choose a different name.")
        if db.execute("SELECT 1 FROM oauth_tokens WHERE source = ? AND expires_at >= ? AND revoked_at IS NULL",
                      (old, core.clock())).fetchone():
            raise ConnectError("Choose a paired agent with a separate name from OAuth sign-in.")
        if not db.execute("SELECT 1 FROM agent_keys WHERE agent = ?", (old,)).fetchone():
            raise ConnectError("Choose a paired agent from connect_list.")
        for table, columns in NAME_COLUMNS.items():
            if table in tables:
                for column in columns:
                    if db.execute(f"SELECT 1 FROM {table} WHERE {column} = ? LIMIT 1", (new,)).fetchone():
                        raise ConnectError("This agent name is in use. Choose a different name.")
        if (any(db.execute(f"SELECT 1 FROM {table} WHERE scope = ? LIMIT 1", (new_scope,)).fetchone() for table in SCOPE_TABLES)
                or db.execute("SELECT 1 FROM handles WHERE destination = 'mailbox' AND ref = ? LIMIT 1", (new,)).fetchone()):
            raise ConnectError("This agent name is in use. Choose a different name.")
        if "webhooks" in tables and db.execute(
            "SELECT 1 FROM webhooks, json_each(webhooks.settings, '$.senders') WHERE value = ? LIMIT 1", (new_scope,),
        ).fetchone():
            raise ConnectError("This agent name is in use. Choose a different name.")

        keys = 0
        for table, columns in NAME_COLUMNS.items():
            if table not in tables:
                continue
            for column in columns:
                count = db.execute(f"UPDATE {table} SET {column} = ? WHERE {column} = ?", (new, old)).rowcount
                if table == "agent_keys":
                    keys = count
        for table in SCOPE_TABLES:
            db.execute(f"UPDATE {table} SET scope = ? WHERE scope = ?", (new_scope, old_scope))
        db.execute("UPDATE handles SET ref = ? WHERE destination = 'mailbox' AND ref = ?", (new, old))
        db.execute("UPDATE routes SET target = json_set(target, '$.agent', ?) "
                   "WHERE destination = 'agent' AND json_extract(target, '$.agent') = ?", (new, old))
        db.execute("UPDATE routes SET target = json_set(target, '$.name', ?) "
                   "WHERE destination = 'agent' AND json_extract(target, '$.name') = ?", (new_scope, old_scope))
        for table in TARGET_TABLES:
            if table in tables:
                db.execute(f"UPDATE {table} SET target = CASE target WHEN ? THEN ? ELSE ? END WHERE target IN (?, ?)",
                           (old, new, new_scope, old, old_scope))
        if "webhooks" in tables:
            db.execute("""UPDATE webhooks SET settings = json_set(settings, '$.senders',
                       json((SELECT json_group_array(CASE value WHEN ? THEN ? ELSE value END)
                        FROM json_each(settings, '$.senders'))))
                       WHERE ? IN (SELECT value FROM json_each(settings, '$.senders'))""", (old_scope, new_scope, old_scope))
        if "mcp_event_subscriptions" in tables:
            db.execute("UPDATE mcp_event_subscriptions SET arguments = json_set(arguments, '$.mailbox_id', ?) "
                       "WHERE json_extract(arguments, '$.mailbox_id') = ?", (new, old))
        for table, column in SENDER_COLUMNS:
            db.execute(f"UPDATE {table} SET {column} = json_set({column}, '$.from.agent', ?) "
                       f"WHERE json_extract({column}, '$.from.agent') = ?", (new, old))
        db.execute("UPDATE handles SET meta = json_set(meta, '$.boundary', ?) WHERE json_extract(meta, '$.boundary') = ?", (new, old))
        for before, after in resources:
            moved = db.execute("UPDATE visibility SET resource = ? WHERE resource = ?", (after, before)).rowcount
            if not moved and before in core.visibility.config:
                core.visibility.set(after, core.visibility.config[before], principal.source, core.clock())
        core.audit.record(origin=principal.origin, source=principal.source, client=principal.client_id,
                          destination="core", action="agent_rename", outcome="ok", target=new, ref=old)
        return keys

    try:
        keys = core.store.tx(run)
    except sqlite3.IntegrityError:
        raise ConnectError("This agent name is in use. Choose a different name.") from None
    core.changed()
    core.memory.changed()
    return {"old": old, "new": new, "keys": keys}
