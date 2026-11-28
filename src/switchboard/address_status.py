from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

from .store import dumps
from .trust import memory_label

if TYPE_CHECKING:
    from .core import Switchboard


def record_configured_routines(core: Switchboard, url: str) -> None:
    current = {block.name: list(block.configured) for block in core.blocks.values()
               if block.manifest.id in {"claude-routine", "grok-routine"} and block.configured}
    row = core.store.one("SELECT value FROM settings WHERE key = 'configured_routine_addresses'")
    previous = json.loads(row["value"]) if row else {}
    addresses = {block: {name: previous.get(block, {}).get(name, url) for name in names} for block, names in current.items()}
    if addresses != previous:
        core.store.x(
            "INSERT INTO settings(key, value, updated_at, updated_by) VALUES ('configured_routine_addresses', ?, ?, 'startup') "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            (dumps(addresses), core.clock()),
        )


def address_change(core: Switchboard) -> tuple[dict[str, Any], str] | None:
    current = core.cfg.public_url
    if not current:
        return None
    change = core.store.one("SELECT ref, target FROM audit WHERE action = 'public_url_changed' ORDER BY id DESC LIMIT 1")
    if not change or change["target"] != current:
        return None

    previous = change["ref"]
    legacy = core.store.one("SELECT ref, at FROM audit WHERE action = 'public_url_changed' ORDER BY id LIMIT 1")
    current_urls = dumps(core.cfg.public_urls)
    tables = {row["name"]: row["has_url"] for row in core.store.q(
        "SELECT t.name, EXISTS (SELECT 1 FROM pragma_table_info(t.name) WHERE name = 'public_url') AS has_url "
        "FROM sqlite_master AS t WHERE t.type = 'table' AND t.name IN ('webhooks', 'routines', 'grok_routines', 'companions')",
    )}

    def names(table: str, condition: str = "") -> list[str]:
        if table not in tables:
            return []
        column = "public_url" if tables[table] else "NULL"
        return [row["name"] for row in core.store.q(
            f"SELECT name FROM {table} WHERE coalesce({column}, CASE WHEN created_at <= ? THEN ? END)"
            f" NOT IN (SELECT value FROM json_each(?)){condition} ORDER BY name", (legacy["at"], legacy["ref"], current_urls),
        )]

    clients = core.store.q(
        "WITH latest AS (SELECT client_id, source, resource, row_number() OVER (PARTITION BY client_id ORDER BY rowid DESC) AS rank "
        "FROM oauth_tokens WHERE expires_at >= ? AND revoked_at IS NULL AND resource IN (SELECT value FROM json_each(?))) "
        "SELECT coalesce(nullif(u.name, ''), nullif(c.name, ''), t.source) AS name FROM latest AS t "
        "LEFT JOIN oauth_client_usage AS u ON u.client_id = t.client_id "
        "LEFT JOIN oauth_clients AS c ON c.client_id = t.client_id "
        "WHERE t.rank = 1 AND coalesce(u.resource, t.resource) NOT IN (SELECT value FROM json_each(?)) ORDER BY name",
        (core.clock(), dumps(core.auth.token_resources), dumps(core.cfg.resources)),
    )
    configured = core.store.one("SELECT value FROM settings WHERE key = 'configured_routine_addresses'")
    configured_names = [name for addresses in json.loads(configured["value"]).values()
                        for name, url in addresses.items() if url not in core.cfg.public_urls] if configured else []
    groups = (
        ("oauth_clients", "OAuth client", [row["name"] for row in clients]),
        ("webhooks", "webhook", names("webhooks", " AND direction = 'in' AND revoked_at IS NULL")),
        ("routines", "routine", sorted(names("routines") + names("grok_routines") + configured_names)),
        ("companions", "companion", names("companions", " AND revoked_at IS NULL")),
    )
    report: dict[str, Any] = {"previous_url": previous, "current_url": current}
    notice = f"SwB changed its address from {previous} to {current}. Update the address in connected apps."
    for key, label, values in groups:
        values = [memory_label("".join(c if c.isprintable() else " " for c in name)) or "Unnamed" for name in values]
        report[key] = {"count": len(values), "names": values}
        if values:
            plural = "s" if len(values) != 1 else ""
            shown = ", ".join(values[:5]) + (f" and {len(values) - 5} more" if len(values) > 5 else "")
            notice += f" Check {len(values)} {label}{plural} ({shown})."
    return report, notice
