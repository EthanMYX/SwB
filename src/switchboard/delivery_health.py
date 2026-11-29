from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .audit import iso

if TYPE_CHECKING:
    from .core import Switchboard


WAKE_REASONS = frozenset({
    "attempt cancelled", "cancelled in flight", "connect_failed", "credentials_rejected", "credentials_unavailable",
    "daily cap reached", "expired in-flight lease", "http_refused", "provider error", "provider_error",
    "provider refused the wake", "rate_limited", "request_unconfirmed", "wake out of scope",
})

_CANDIDATE = """h.destination = 'mailbox' AND h.status = 'delivered'
    AND CASE WHEN json_valid(h.meta) AND json_valid(h.state) THEN
    json_extract(h.meta, '$.owner_archived') IS NOT 1
    AND json_extract(h.meta, '$.notice') IS NULL
    AND json_extract(h.state, '$.routine') IS NULL
    AND json_extract(h.state, '$.routine_wake') IS NOT 'fired'
    AND json_extract(h.state, '$.delivery_picked_up') IS NOT 1
    ELSE 0 END"""
_CANDIDATE_TABLE = "handles h INDEXED BY handles_delivery_unpicked"
_FIRST_ITEM = """JOIN inbox i ON i.id = (
    SELECT id FROM inbox WHERE handle = h.handle AND owner = h.owner
        AND destination = 'mailbox' AND kind != 'context' ORDER BY id LIMIT 1
)"""
_PICKED_UP = """(EXISTS (SELECT 1 FROM inbox_cursors c WHERE c.owner = i.owner
    AND c.handle IN ('*', h.handle) AND c.cursor >= i.id)
    OR EXISTS (SELECT 1 FROM inbox_push_receipts r WHERE r.item_id = i.id))"""


def compact_pickups(core: Switchboard) -> None:
    core.store.n(f"""UPDATE handles SET state = json_set(state, '$.delivery_picked_up', 1)
        WHERE handle IN (SELECT h.handle FROM {_CANDIDATE_TABLE} {_FIRST_ITEM} WHERE {_CANDIDATE} AND {_PICKED_UP})""")


def uncollected_wake_failures(core: Switchboard) -> set[str]:
    rows = core.store.q(f"""SELECT DISTINCT h.owner FROM {_CANDIDATE_TABLE} {_FIRST_ITEM} WHERE {_CANDIDATE}
        AND json_extract(h.state, '$.routine_wake') IN ('failed', 'ambiguous')
        AND COALESCE(json_extract(h.state, '$.routine_wake_reason'), '') NOT IN ('attempt cancelled', 'credentials_rejected')
        AND NOT {_PICKED_UP}""")
    return {row["owner"] for row in rows}


def stuck_handles(core: Switchboard, *, handle: str | None = None) -> list[dict[str, Any]]:
    now = core.clock()
    cutoff = now - core.cfg.stuck_handle_s
    only_handle = " AND h.handle = ?" if handle is not None else ""
    candidates = "handles h" if handle is not None else _CANDIDATE_TABLE
    args = (now, cutoff, cutoff, handle) if handle is not None else (now, cutoff, cutoff)
    rows = core.store.q(f"""
        SELECT h.handle, h.owner AS agent, h.project, CAST(? - i.at AS INTEGER) AS age,
            CASE json_extract(h.state, '$.routine_wake')
                WHEN 'pending' THEN 'wake_pending'
                WHEN 'failed' THEN 'wake_failed'
                WHEN 'ambiguous' THEN 'wake_ambiguous'
                WHEN 'skipped' THEN 'wake_out_of_scope'
                ELSE CASE WHEN json_extract(h.state, '$.inbox_listener_failed') = 1
                    THEN 'inbox_listener_failed' ELSE 'no_pickup' END
            END AS reason
        FROM {candidates} {_FIRST_ITEM}
        WHERE {_CANDIDATE} AND h.created_at <= ? AND i.at <= ? AND NOT {_PICKED_UP}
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
