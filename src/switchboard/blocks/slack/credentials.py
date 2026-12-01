from __future__ import annotations

import re
from typing import Any

import httpx

from ...claims import ClaimInputError, Field

TOKEN_PREFIXES = {"slack_bot": "xoxb-", "slack_user": "xoxp-", "slack_app": "xapp-"}
TOKEN_LABELS = {"bot": "Bot token", "user": "User token", "app": "App-level token"}


def slack_workspace(label: str, names: dict[str, str]) -> tuple[str, str, list[Field]]:
    apps = "https://api.slack.com/apps"
    text = {"bot": "OAuth & Permissions, Bot User OAuth Token (xoxb-).",
            "user": "OAuth & Permissions, User OAuth Token (xoxp-).",
            "app": "Basic Information, App-Level Tokens, with connections:write (xapp-)."}
    fields = [Field(env, TOKEN_LABELS[kind], f"slack_{kind}", text[kind], link=apps) for kind, env in names.items()]
    return f"Slack workspace {label}", "slack", fields


def validate_token(kind: str, value: str) -> None:
    prefix = TOKEN_PREFIXES[kind]
    rotating = r"(?:xoxe\.)?" if kind != "slack_app" else ""
    if not re.fullmatch(rotating + prefix + r"[A-Za-z0-9_-]+", value):
        raise ClaimInputError(f"Use a Slack token that starts with {prefix}")


async def slack_identity(token: str) -> dict[str, Any] | None:
    """The workspace a bot token belongs to, from auth.test, or None when Slack does not confirm it."""
    try:
        async with httpx.AsyncClient(timeout=5) as http:
            response = await http.post("https://slack.com/api/auth.test", headers={"Authorization": f"Bearer {token}"})
        data = response.json()
    except (httpx.RequestError, ValueError):
        return None
    if not isinstance(data, dict) or data.get("ok") is not True or not isinstance(data.get("team_id"), str):
        return None
    return data


async def enable_from_token(core: Any, token: str, agent: str | None, identity_kind: str = "bot") -> str:
    """Turn on Slack for the workspace a bot or user token belongs to. The app token arrives later through its claim link."""
    from ...slack.config import LABEL_RE, TEAM_RE

    identity = await slack_identity(token)
    if identity is None or not TEAM_RE.match(identity["team_id"]):
        raise ValueError("Slack did not confirm this token.")
    label = re.sub(r"[^a-z0-9]+", "-", str(identity.get("team") or identity["team_id"]).lower()).strip("-")[:32] or identity["team_id"].lower()
    if not LABEL_RE.match(label):
        label = identity["team_id"].lower()
    prefix = "SLACK_" + re.sub(r"[^A-Z0-9]+", "_", label.upper()).strip("_")
    token_env, app_env = f"{prefix}_{identity_kind.upper()}_TOKEN", f"{prefix}_APP_TOKEN"
    core.claims.save_secret(token_env, token)
    write = "free" if identity_kind == "bot" else "approval"
    workspace = {"team_id": identity["team_id"], "intake": "socket", "app_token_env": app_env,
                 "identities": {identity_kind: {"token_env": token_env, "write": write}}, **({"user_only": True} if identity_kind == "user" else {})}
    settings: dict[str, Any] = {"workspaces": {label: workspace}}
    if agent and LABEL_RE.match(agent):
        settings["agents"] = {agent: {"workspaces": {label: [identity_kind]}}}
    await core.add_block("slack", "slack", settings)
    return label


async def check_slack_auth(kind: str, token: str) -> bool | None:
    method = "apps.connections.open" if kind == "slack_app" else "auth.test"
    try:
        async with httpx.AsyncClient(timeout=3) as http:
            response = await http.post(f"https://slack.com/api/{method}", headers={"Authorization": f"Bearer {token}"})
        if response.status_code == 429 or response.status_code >= 500:
            return None
        data = response.json()
    except (httpx.RequestError, ValueError):
        return None
    if isinstance(data, dict) and data.get("error") not in ("internal_error", "fatal_error", "service_unavailable", "ratelimited"):
        if isinstance(ok := data.get("ok"), bool):
            return ok
    return None
