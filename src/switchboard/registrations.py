"""Self-registration: an agent asks to add a target, SwB keeps it pending, and the owner approves it from a one-time link.

On approval SwB calls the block's apply_registration with the target and any credential the owner pasted, and the
target works at once.
"""

from __future__ import annotations

import json
import secrets
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .auth import Principal
    from .core import Switchboard

SCHEMA = ("CREATE TABLE IF NOT EXISTS registrations (id TEXT PRIMARY KEY, block TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, "
          "label TEXT NOT NULL, created_by TEXT, created_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending')")
PREFIX = "SWB_REGISTER_"
APPROVAL = "approval"
APPROVE = "approve"


class RegistrationError(Exception):
    pass


class Registrations:
    def __init__(self, core: "Switchboard"):
        self.core = core
        core.store.x(SCHEMA)
        core.claims.register_kind(APPROVAL, self._check)

    @staticmethod
    def _check(value: str) -> None:
        if value != APPROVE:
            from .claims import ClaimInputError

            raise ClaimInputError("Approve the request")

    def request(self, principal: "Principal", *, block: str, kind: str, target: dict[str, Any],
                label: str, secret: str | None = None) -> dict[str, Any]:
        """Keep the target pending and return the person step with its one-time approval link."""
        if not self.core.cfg.public_url:
            raise RegistrationError("Set public_url so SwB can make an approval link.")
        same = self.core.store.one("SELECT id FROM registrations WHERE block = ? AND kind = ? AND target = ? AND status = 'pending'",
                                   (block, kind, json.dumps(target, sort_keys=True)))
        rid = same["id"] if same else secrets.token_hex(8).upper()
        if same is None:
            self.core.store.x("INSERT INTO registrations(id, block, kind, target, label, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
                              (rid, block, kind, json.dumps(target, sort_keys=True), label, principal.source, self.core.clock()))
        link = self.core.claims.mint(PREFIX + rid, self.core.cfg.public_url, kind="token" if secret else APPROVAL,
                                     label=secret or f"Add {label}")
        do = f"Open this link and approve {label}." if secret is None else f"Open this link, paste the {secret} and approve {label}."
        return {"by": "person", "do": do, "link": link, "pending": rid}

    def status(self, rid: str) -> str:
        row = self.core.store.one("SELECT status FROM registrations WHERE id = ?", (rid,))
        if row is None:
            return "expired"
        if row["status"] == "pending" and not self.core.claims.pending(PREFIX + rid):
            return "expired"
        return row["status"]

    def owns(self, name: str) -> bool:
        return name.startswith(PREFIX)

    async def approved(self, name: str) -> None:
        rid = name.removeprefix(PREFIX)
        row = self.core.store.one("SELECT * FROM registrations WHERE id = ? AND status = 'pending'", (rid,))
        if row is None:
            return
        secret = self.core.claims.secret(name)
        block = self.core.blocks.get(row["block"])
        if block is None or not hasattr(block, "apply_registration"):
            raise RegistrationError(f"SwB has no {row['block']} block to add this target.")
        await block.apply_registration(json.loads(row["target"]), None if secret == APPROVE else secret, created_by=row["created_by"])
        self.core.store.x("UPDATE registrations SET status = 'approved' WHERE id = ?", (rid,))
        if secret == APPROVE:
            self.core.store.x("DELETE FROM secrets WHERE name = ?", (name,))
        self.core.changed()
