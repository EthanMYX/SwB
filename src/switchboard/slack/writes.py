from __future__ import annotations

import asyncio
import logging
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any, Awaitable, Callable

import httpx
from aiohttp import ClientConnectionError, ClientConnectorError
from slack_sdk.errors import SlackApiError

from ..i18n import t
from ..notice_title import NoticeTitle
from .config import Grant
from .personas import resolve_persona
from .slack import slack_error

if TYPE_CHECKING:
    from .engine import SlackEngine as Core

log = logging.getLogger("switchboard.slack.writes")

DECIDER_KINDS = ("slack", "admin")
OWNER_RELAY = "relay:owner"
"""The one key that posts as the owner without approval: only the dots block holds it, only for owner-trust senders (his
own Slack messages and his own agents), and only into a dot DM or group DM of his, or the dots relay channel. Every other user-identity post keeps its write policy."""


class WriteError(RuntimeError):
    pass


class WriteDecisionError(WriteError):
    def __init__(self, key: str, **values: Any):
        self.key, self.values = key, values
        super().__init__(self.message("en"))

    def message(self, locale: str) -> str:
        return t(self.key, locale=locale, **self.values)


class NoticeFailure(RuntimeError):
    pass


async def send_notice(call: Callable[..., Awaitable[Any]], *, safe_to_repeat: bool = True, **kwargs: Any) -> Any:
    for attempt in range(3):
        delay = 0.25 * 2 ** attempt
        try:
            async with asyncio.timeout(10):
                response = await call(**kwargs)
            if response.get("ok") is not True:
                raise NoticeFailure("Slack rejected the notice")
            return response
        except SlackApiError as exc:
            status = getattr(exc.response, "status_code", None)
            if status == 429:
                headers = getattr(exc.response, "headers", None) or {}
                try:
                    delay = max(delay, float(next((v for k, v in headers.items() if k.lower() == "retry-after"), delay)))
                except (TypeError, ValueError):
                    pass
            elif status in (408, 425) or isinstance(status, int) and status >= 500:
                if not safe_to_repeat:
                    raise NoticeFailure("Slack notice delivery could not be confirmed") from None
            else:
                raise NoticeFailure("Slack rejected the notice") from None
        except (ConnectionRefusedError, ClientConnectorError, httpx.ConnectError, httpx.ConnectTimeout):
            pass
        except (TimeoutError, ClientConnectionError, httpx.TransportError):
            if not safe_to_repeat:
                raise NoticeFailure("Slack notice delivery could not be confirmed") from None
        if attempt == 2 or delay > 5:
            raise NoticeFailure("Slack notice retry limit reached")
        await asyncio.sleep(delay)


@dataclass(frozen=True)
class Actor:
    """Who decides a write request. Agents (MCP callers) never get an Actor that can decide."""

    kind: str
    id: str
    workspace: str | None = None

    def __str__(self) -> str:
        return f"{self.kind}:{self.id}"


class WriteGate:
    def __init__(self, core: "Core"):
        self.core = core
        self._notice_jobs: set[tuple[str, str]] = set()

    async def submit(
        self,
        key: Grant,
        workspace: str,
        identity: str,
        action: str,
        params: dict[str, Any],
        persona_id: str | None = None,
        force_approval: bool = False,
        *,
        thread_only: bool = False,
        requester: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        cfg = self.core.config
        store = self.core.store
        ws = cfg.workspaces.get(workspace)
        if ws is None or identity not in key.identities_for(workspace):
            raise WriteError(f"agent {key.id!r} may not use {identity} in {workspace!r}")
        policy = ws.identities[identity].write
        if key.id == OWNER_RELAY:
            if not (identity == "user" and action == "post_message" and (workspace, params.get("channel")) in self.core.owner_channels):
                raise WriteError("the owner relay key posts only as the owner, into a relay channel")
            policy = "free"
        if policy == "never":
            store.audit(f"agent:{key.id}", "write_refused", workspace, identity, action=action, params=params, reason="policy never")
            raise WriteError(f"writes as {identity} in {workspace} are disabled (policy: never)")
        thread_persona = (self.core.thread_persona(workspace, params.get("channel"), params.get("thread_ts"), agent=key.id)
                          if action == "post_message" and not thread_only else None)
        persona_d = None
        if action == "post_message":
            personas = self.core.personas()
            persona = resolve_persona(cfg, ws, identity, key, persona_id, personas, thread_persona, workspace_default=False)
            if persona is not None:
                persona_d = asdict(persona)
            elif identity == "bot" and ws.default_persona and ws.default_persona in personas:
                persona_d = {**asdict(personas[ws.default_persona]), "workspace_default": True}
        loop_guard = False
        if identity == "bot" and action == "post_message" and params.get("thread_ts") and policy == "free" and not force_approval:
            count = store.bot_posts_in_thread(workspace, params["channel"], params["thread_ts"], since=self.core.clock() - 3600)
            if count >= ws.bot_thread_posts_per_hour:
                loop_guard = True
                store.audit(f"agent:{key.id}", "loop_guard", workspace, identity, channel=params["channel"], thread_ts=params["thread_ts"], posts_last_hour=count, limit=ws.bot_thread_posts_per_hour)
        if policy == "approval" or force_approval or loop_guard:
            if thread_only:
                raise WriteError("thread-only reply would need approval")
            req = store.create_request(
                workspace=workspace,
                identity=identity,
                action=action,
                params=params,
                persona=persona_d,
                key_id=key.id,
                ttl_seconds=cfg.approvals.ttl_minutes * 60,
                requester=requester,
            )
            store.audit(f"agent:{key.id}", "write_requested", workspace, identity, request_id=req["id"], action=action, params=params, persona=persona_d)
            await self._deliver_notice(req, "open")
            result = {
                "status": "pending_approval",
                "request_id": req["id"],
                "expires_at": req["expires_at"],
                "note": "Queued for the owner's approval out of band (Slack DM or the switchboard page). Agents cannot approve; check slack_write_requests later.",
            }
            if loop_guard:
                result["reason"] = f"loop guard: {ws.bot_thread_posts_per_hour} bot posts in this thread in the last hour"
            return result
        return {"status": "sent", **await self._execute(workspace, identity, action, params, persona_d, actor=f"agent:{key.id}")}

    async def _execute(self, workspace: str, identity: str, action: str, params: dict, persona: dict | None, actor: str, request_id: str | None = None) -> dict[str, Any]:
        store = self.core.store
        try:
            result = await self.core.runtime(workspace).execute(identity, action, params, persona)
        except Exception as exc:
            store.audit(actor, "write_failed", workspace, identity, action=action, params=params, request_id=request_id, error=slack_error(exc))
            raise WriteError(f"{action} failed: {slack_error(exc)}") from exc
        store.audit(actor, "write_sent", workspace, identity, action=action, params=params, persona=persona, request_id=request_id, result=result)
        return result

    async def decide(self, request_id: str, approve: bool, actor: Actor) -> dict[str, Any]:
        store = self.core.store
        cfg = self.core.config
        if actor.kind not in DECIDER_KINDS:
            store.audit(str(actor), "decision_refused", request_id=request_id, reason="not an owner channel")
            raise WriteError("write requests are decided only by the owner, out of band")
        approvers = cfg.approvers()
        if actor.kind == "slack" and not ((actor.workspace, actor.id) in approvers if actor.workspace else actor.id in {u for _, u in approvers}):
            store.audit(str(actor), "decision_refused", request_id=request_id, reason="not the approver")
            raise WriteError("only the configured approver can decide write requests")
        req = store.get_request(request_id)
        if req is None:
            raise WriteDecisionError("owner.slack.approval.missing", id=request_id)
        if req["status"] == "pending" and self.core.clock() >= req["expires_at"]:
            await self.sweep()
            req = store.get_request(request_id)
        if req["status"] != "pending":  # type: ignore[index]
            raise WriteDecisionError("owner.slack.approval.alreadyDecided", id=request_id, status=req["status"])  # type: ignore[index]
        now = self.core.clock()
        if not approve:
            if not store.transition_request(request_id, "pending", "rejected", decided_at=now, decided_by=str(actor)):
                raise WriteDecisionError("owner.slack.approval.stateChanged", id=request_id)
            store.audit(str(actor), "write_rejected", req["workspace"], req["identity"], request_id=request_id)
        else:
            if not store.transition_request(request_id, "pending", "approved", decided_at=now, decided_by=str(actor)):
                raise WriteDecisionError("owner.slack.approval.stateChanged", id=request_id)
            store.audit(str(actor), "write_approved", req["workspace"], req["identity"], request_id=request_id)
            try:
                result = await self._execute(req["workspace"], req["identity"], req["action"], req["params"], req["persona"], actor=str(actor), request_id=request_id)
                store.transition_request(request_id, "approved", "sent", result=result)
            except WriteError as exc:
                store.transition_request(request_id, "approved", "failed", result={"error": str(exc)})
        final = store.get_request(request_id)
        await self._close_notice(final)  # type: ignore[arg-type]
        return final  # type: ignore[return-value]

    async def sweep(self) -> list[dict[str, Any]]:
        store = self.core.store
        expired = store.expire_requests()
        for req in expired:
            store.audit("system", "write_expired", req["workspace"], req["identity"], request_id=req["id"])
            await self._close_notice(req)
        for row in store._exec(
            "SELECT id FROM write_requests"
            " WHERE status='pending' AND json_extract(notice,'$.open') IN ('pending','posting','failed')"
            " OR status IN ('sent','rejected','expired','failed') AND ("
            " json_extract(notice,'$.open') IS NOT NULL AND COALESCE(json_extract(notice,'$.close'),'pending') IN ('pending','failed')"
            " OR ? AND json_extract(notice,'$.close') IN ('sent','fallback') AND COALESCE(json_extract(notice,'$.cleared'),0)=0)",
            (self.core.owner_notice_clear is not None,),
        ).fetchall():
            req = store.get_request(row["id"])
            if req is not None:
                if req["status"] == "pending":
                    await self._deliver_notice(req, "open")
                else:
                    await self._close_notice(req)
        return expired

    async def _close_notice(self, req: dict[str, Any]) -> None:
        await self._deliver_notice(req, "close")
        if (clear := self.core.owner_notice_clear) is None:
            return
        rid, store = req["id"], self.core.store
        current = store.get_request(rid)
        if current is None or current["status"] not in ("sent", "rejected", "expired", "failed"):
            return
        notice = current["notice"] or {}
        if notice.get("close") not in ("sent", "fallback") or notice.get("cleared"):
            return
        try:
            for phase in ("open", "close", "response"):
                clear(f"slack:approval:{rid}:{phase}")
        except Exception:
            log.warning("Slack approval notices could not be cleared")
            return
        store.set_request_notice(rid, {**notice, "cleared": True})

    def owner_notice(self, key: str, subject: str, text: str) -> bool:
        callback = self.core.owner_notice
        if callback is None:
            return False
        try:
            callback(key, subject, text)
        except Exception:
            log.warning("Slack owner notice is temporarily unavailable")
            return False
        return True

    async def _deliver_notice(self, req: dict[str, Any], phase: str) -> None:
        rid, store = req["id"], self.core.store
        job = (rid, phase)
        if job in self._notice_jobs or phase == "close" and (rid, "open") in self._notice_jobs:
            return
        current = store.get_request(rid)
        if current is None:
            return
        notice = dict(current.get("notice") or {})
        state = notice.get(phase)
        if state in ("sent", "fallback") or phase == "open" and current["status"] != "pending":
            return
        self._notice_jobs.add(job)
        try:
            reason = notice.get(f"{phase}_error")
            fallback_phase = phase
            if phase == "close" and notice.get("open") != "sent" and not all(notice.get(k) for k in ("workspace", "channel", "ts")):
                if notice.get("open") == "fallback":
                    store.set_request_notice(rid, {**notice, "close": "fallback"})
                    return
                fallback_phase = "open"
                reason = reason or notice.get("open_error") or "Slack approval card is unavailable"
            if state == "posting":
                reason = "Slack notice delivery could not be confirmed"
            if not reason:
                store.set_request_notice(rid, {**notice, phase: "pending"})
                try:
                    if phase == "open":
                        notice.update(await self.core.notify_request(current))
                    else:
                        await self.core.close_notice(current)
                except NoticeFailure as exc:
                    reason = str(exc)
                except Exception:
                    reason = "Slack notice delivery could not be confirmed"
            if not reason:
                notice[phase] = "sent"
            else:
                notice[phase] = "failed"
                notice[f"{phase}_error"] = reason
                store.set_request_notice(rid, notice)
                outcome = "needs approval" if phase == "open" else f"is {current['status']}"
                latest = store.get_request(rid)
                if (phase == "close" or latest is not None and latest["status"] == "pending") and self.owner_notice(
                    f"slack:approval:{rid}:{fallback_phase}", NoticeTitle("slackApprovalNotification", "Slack approval notification issue"),
                    f"Request {rid} in workspace {current['workspace']} {outcome}. Open Slack write requests in SwB.",
                ):
                    notice[phase] = "fallback"
            store.set_request_notice(rid, notice)
        finally:
            self._notice_jobs.discard(job)
        if phase == "open" and (final := store.get_request(rid)) is not None and final["status"] not in ("pending", "approved"):
            await self._close_notice(final)
