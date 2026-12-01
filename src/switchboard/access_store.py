"""Owner-set per-agent access limits, stored beside the config limits in auth.key_scopes, auth.key_tools and auth.key_targets."""

from __future__ import annotations

import json
import sqlite3
from typing import Any

from .config import Config
from .store import Store

KINDS = ("scopes", "tools", "targets")


class AccessError(ValueError):
    pass


class AccessStore:
    """Stored limits are copied into the config dicts in place, so every reader of cfg.key_* sees them.
    A config entry of a kind always wins and stays read-only here."""

    def __init__(self, store: Store, cfg: Config):
        self.store = store
        self.cfg = cfg
        store.x("CREATE TABLE IF NOT EXISTS agent_access (agent TEXT PRIMARY KEY, scopes TEXT, tools TEXT, targets TEXT, "
                "set_by TEXT, set_at REAL)")
        self.from_config = {kind: frozenset(self._limits(kind)) for kind in KINDS}
        for row in store.q("SELECT * FROM agent_access"):
            for kind in KINDS:
                if row[kind] is not None and row["agent"] not in self.from_config[kind]:
                    self._limits(kind)[row["agent"]] = tuple(json.loads(row[kind]))

    def _limits(self, kind: str) -> dict[str, tuple[str, ...]]:
        return getattr(self.cfg, f"key_{kind}")

    def source(self, agent: str, kind: str) -> str | None:
        if agent in self.from_config[kind]:
            return "config"
        return "stored" if agent in self._limits(kind) else None

    def get(self, agent: str) -> dict[str, Any]:
        out: dict[str, Any] = {"agent": agent}
        for kind in KINDS:
            value = self._limits(kind).get(agent)
            out[kind] = None if value is None else list(value)
        out["source"] = {kind: self.source(agent, kind) for kind in KINDS}
        return out

    def set(self, agent: str, values: dict[str, list[str] | None], by: str) -> dict[str, Any]:
        """Set the given kinds for one agent; a None value removes that limit. Kinds left out keep their value."""
        if blocked := [kind for kind in values if agent in self.from_config[kind]]:
            raise AccessError(",".join(blocked))
        stored = {kind: None if agent in self.from_config[kind] else self._limits(kind).get(agent) for kind in KINDS}
        stored.update({kind: None if value is None else tuple(value) for kind, value in values.items()})

        def run(db: sqlite3.Connection) -> None:
            if all(value is None for value in stored.values()):
                db.execute("DELETE FROM agent_access WHERE agent = ?", (agent,))
                return
            db.execute(
                "INSERT INTO agent_access(agent, scopes, tools, targets, set_by, set_at) VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(agent) DO UPDATE SET scopes = excluded.scopes, tools = excluded.tools, targets = excluded.targets, "
                "set_by = excluded.set_by, set_at = excluded.set_at",
                (agent, *(None if stored[kind] is None else json.dumps(list(stored[kind])) for kind in KINDS), by, self.store.clock()),
            )

        self.store.tx(run)
        for kind, value in values.items():
            if value is None:
                self._limits(kind).pop(agent, None)
            else:
                self._limits(kind)[agent] = tuple(value)
        return self.get(agent)
