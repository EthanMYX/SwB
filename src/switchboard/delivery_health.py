from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .audit import iso

if TYPE_CHECKING:
    from .core import Switchboard


WAKE_REASONS = frozenset({
    "attempt cancelled", "cancelled in flight", "connect_failed", "credentials_rejected", "credentials_unavailable",
    "daily cap reached", "expired in-flight lease", "http_refused", "provider error", "provider_error",
    "provider refused the wake", "rate_limited", "request_unconfirmed",
})


def stuck_handles(core: Switchboard, *, handle: str | None = None) -> list[dict[str, Any]]:
    now = core.clock()
    cutoff = now - core.cfg.stuck_handle_s
    only_handle = " AND h.handle = ?" if handle is not None else ""
    args = (now, cutoff, cutoff, handle) if handle is not None else (now, cutoff, cutoff)
    rows = core.store.q(f"""
        SELECT h.handle, h.owner AS agent, h.project, CAST(? - i.at AS INTEGER) AS age,
            CASE json_extract(h.state, '$.routine_wake')
                WHEN 'pending' THEN 'wake_pending'
                WHEN 'failed' THEN 'wake_failed'
                WHEN 'ambiguous' THEN 'wake_ambiguous'
                ELSE CASE WHEN json_extract(h.state, '$.inbox_listener_failed') = 1
                    THEN 'inbox_listener_failed' ELSE 'no_pickup' END
            END AS reason
        FROM handles h JOIN inbox i ON i.id = (
            SELECT id FROM inbox WHERE handle = h.handle AND owner = h.owner
                AND destination = 'mailbox' AND kind != 'context' ORDER BY id LIMIT 1
        )
        WHERE h.destination = 'mailbox' AND h.status = 'delivered' AND h.created_at <= ? AND i.at <= ?
            AND json_extract(h.meta, '$.owner_archived') IS NOT 1
            AND json_extract(h.meta, '$.notice') IS NULL
            AND json_extract(h.state, '$.routine') IS NULL
            AND json_extract(h.state, '$.routine_wake') IS NOT 'fired'
            AND NOT EXISTS (SELECT 1 FROM inbox_cursors c WHERE c.owner = i.owner
                AND c.handle IN ('*', h.handle) AND c.cursor >= i.id)
            AND NOT EXISTS (SELECT 1 FROM inbox_push_receipts r WHERE r.item_id = i.id)
            {only_handle}
        ORDER BY i.at, h.handle
    """, args)
    return [dict(row) for row in rows]


def record_push(core: Switchboard, item_id: int, transport: str, *, digest_count: int | None = None) -> None:
    core.store.x("""INSERT INTO inbox_push_receipts (item_id, transport, at)
        SELECT id, ?, ? FROM inbox WHERE id = ? AND destination = 'mailbox' AND kind != 'context'
            AND (? != 'poll' OR kind != 'watch_digest' OR json_extract(data, '$.count') = ?)
        ON CONFLICT(item_id, transport) DO NOTHING""", (transport, core.clock(), item_id, transport, digest_count))


def push_receipts(core: Switchboard, handle: str) -> list[dict[str, Any]]:
    rows = core.store.q("""SELECT r.transport, r.at FROM inbox_push_receipts r JOIN inbox i ON i.id = r.item_id
        WHERE i.handle = ? ORDER BY r.at, r.transport""", (handle,))
    return [{"transport": row["transport"], "at": iso(row["at"])} for row in rows]
