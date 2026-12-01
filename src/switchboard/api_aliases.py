"""Owner console routes for target aliases and Grok routine removal."""

from __future__ import annotations

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .api_write import _Body, _body, _error, _owner
from .audit import iso
from .blocks import BlockError
from .targets import CAPTAIN_SLUG, SLUG_RE


class _AliasBody(_Body):
    alias: str
    target: str


def _row(row: dict) -> dict:
    return {"alias": row["alias"], "target": row["target"], "set_by": row["set_by"], "set_at": iso(row["set_at"])}


async def alias_list(request: Request) -> JSONResponse:
    rows = request.app.state.core.store.q("SELECT alias, target, set_by, set_at FROM target_aliases ORDER BY alias")
    return JSONResponse({"aliases": [_row(r) for r in rows]})


async def alias_set(request: Request) -> JSONResponse:
    core = request.app.state.core
    body = await _body(request, _AliasBody)
    if body is None:
        return _error("invalid_request")
    alias, target = body.alias.strip().lower(), body.target.strip()
    if not SLUG_RE.fullmatch(alias):
        return _error("invalid_alias")
    targets = await core.targets()
    if target not in {t["address"] for t in targets}:
        return _error("target_not_found")
    config = {name.casefold() for name in core.cfg.targets.get("aliases") or {}}
    owner = _owner(request)
    if (alias == CAPTAIN_SLUG or alias in config or alias in core.slug_map(targets)
            or core.store.one("SELECT 1 FROM target_aliases WHERE alias = ?", (alias,))):
        core.audit.record(origin=owner.origin, source=owner.source, client=owner.client_id, destination="core",
                          action="alias_set", outcome="refused", ref=alias, detail="alias_taken")
        return _error("alias_taken", 409)
    row = {"alias": alias, "target": target, "set_by": owner.source, "set_at": core.clock()}
    core.store.x("INSERT INTO target_aliases(alias, target, set_by, set_at) VALUES (?,?,?,?)",
                 (alias, target, row["set_by"], row["set_at"]))
    core.changed()
    core.audit.record(origin=owner.origin, source=owner.source, client=owner.client_id, destination="core",
                      action="alias_set", outcome="ok", target=target, ref=alias)
    return JSONResponse(_row(row))


async def alias_remove(request: Request) -> JSONResponse:
    core = request.app.state.core
    alias = request.path_params["alias"].strip().lower()
    row = core.store.one("SELECT target FROM target_aliases WHERE alias = ?", (alias,))
    removed = bool(row) and bool(core.store.n("DELETE FROM target_aliases WHERE alias = ?", (alias,)))
    owner = _owner(request)
    core.audit.record(origin=owner.origin, source=owner.source, client=owner.client_id, destination="core",
                      action="alias_remove", outcome="ok" if removed else "refused",
                      target=row["target"] if removed else None, ref=alias)
    if not removed:
        return _error("alias_not_found", 404)
    core.changed()
    return JSONResponse({"alias": alias, "removed": True})


async def grok_routine_remove(request: Request) -> JSONResponse:
    core = request.app.state.core
    name = request.path_params["name"]
    selected = request.query_params.get("block")
    block = next((b for b in core.blocks.values() if b.manifest.id == "grok-routine"
                  and (selected is None or b.name == selected)), None)
    try:
        removed = block.remove(name) if block else False
    except BlockError:
        return _error("routine_not_removed")
    owner = _owner(request)
    core.audit.record(origin=owner.origin, source=owner.source, client=owner.client_id, destination="grok-routine",
                      action="routine_remove", outcome="ok" if removed else "refused", target=name if removed else None)
    if not removed:
        return _error("routine_not_found", 404)
    return JSONResponse({"name": name, "removed": True})


ROUTES: list[Route] = [
    Route("/aliases", alias_list, methods=["GET"]),
    Route("/aliases", alias_set, methods=["POST"]),
    Route("/aliases/{alias}", alias_remove, methods=["DELETE"]),
    Route("/grok-routines/{name}/remove", grok_routine_remove, methods=["POST"]),
]
