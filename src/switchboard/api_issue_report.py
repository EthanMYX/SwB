from __future__ import annotations

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .api_write import _Body, _body, _error
from .issue_report import REPO_URL, close_draft, diagnostics, diagnostics_text, drafts, find_draft, redact, report


class _ReportBody(_Body):
    title: str = ""
    summary: str = ""
    what_happened: str = ""
    expected: str = ""
    steps: str = ""
    notes: str = ""
    notice: str | None = None
    draft_id: str | None = None


async def issue_report(request: Request) -> JSONResponse:
    core = request.app.state.core
    notice = redact(request.query_params.get("notice", "").strip())[:200] or None
    diag = diagnostics(core, user_agent=request.headers.get("user-agent"), notice=notice)
    return JSONResponse({"repo_url": REPO_URL, "diagnostics": {"text": diagnostics_text(diag), "fields": diag["fields"]},
                         "drafts": drafts(core)})


async def issue_report_url(request: Request) -> JSONResponse:
    body = await _body(request, _ReportBody)
    if body is None:
        return _error("invalid_request")
    core = request.app.state.core
    draft = find_draft(core, body.draft_id) if body.draft_id else None
    if body.draft_id and draft is None:
        return _error("not_found", 404)
    out = report(core, None, body.model_dump(), user_agent=request.headers.get("user-agent"),
                 drafted_by=draft["agent"] if draft else None)
    return JSONResponse({k: out[k] for k in ("url", "trimmed", "diagnostics", "fields")})


async def issue_draft_close(request: Request) -> Response:
    if not close_draft(request.app.state.core, request.path_params["id"]):
        return _error("not_found", 404)
    return Response(status_code=204)


ISSUE_REPORT_ROUTES = [
    Route("/issue-report", issue_report, methods=["GET"]),
    Route("/issue-report/url", issue_report_url, methods=["POST"]),
    Route("/issue-report/drafts/{id}/close", issue_draft_close, methods=["POST"]),
]
