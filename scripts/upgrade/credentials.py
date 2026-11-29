"""Exercise owner claim links against an isolated loopback SwB deployment.

Run both servers in a network-isolated environment. Use Slack without polling or
sockets and set Discord and Telegram connect false.
"""

import hmac
import ipaddress
import re
import secrets
from urllib.parse import urlsplit

from contracts import Failure, require


PROVIDERS = ("slack", "discord", "telegram", "github")
SLACK_PREFIX = {"BOT": "xoxb-", "USER": "xoxp-", "APP": "xapp-"}
CLAIM_PATH = re.compile(r"/claim/[A-Za-z0-9_-]{43}")
CSRF = re.compile(r'name="csrf" value="([a-f0-9]{64})"')
PING_BODY = b'{"zen":"upgrade fixture"}'


def _loopback(api):
    try:
        base = urlsplit(str(api.base))
        local = base.hostname == "localhost" or ipaddress.ip_address(base.hostname).is_loopback
    except ValueError:
        local = False
    require(local and base.scheme in ("http", "https"), "Credential fixtures require a loopback server.")


def _request(api, method, path, label, *, expected=200, **kwargs):
    try:
        return api.request(method, path, expected=expected, follow_redirects=False, **kwargs)
    except Exception:
        raise Failure(f"{label} failed (expected HTTP {expected}).") from None


def _json(response, label):
    try:
        data = response.json()
    except Exception:
        raise Failure(f"{label} did not return an object.") from None
    require(isinstance(data, dict), f"{label} did not return an object.")
    return data


def _status(api):
    label = "Owner credential status"
    response = _request(api, "GET", "/healthz", label, use_cookie=False,
                        headers={"Authorization": f"Bearer {api.owner}"})
    status = _json(response, label)
    require(all(isinstance(status.get(key), dict) for key in ("block_setup", "blocks", "destinations")),
            "Owner credential status omitted provider details.")
    return status


def _missing(status, provider):
    setup = status["block_setup"].get(provider)
    require(isinstance(setup, dict) and setup.get("enabled") is True, f"{provider} credential block is disabled.")
    missing = setup.get("missing_env")
    require(isinstance(missing, list) and all(isinstance(name, str) for name in missing),
            f"{provider} credential setup status omitted its missing fields.")
    return missing


def _slack_workspaces(status):
    destination = status["destinations"].get("slack")
    workspaces = destination.get("workspaces") if isinstance(destination, dict) else None
    require(isinstance(workspaces, dict) and len(workspaces) == 1, "Slack fixture requires one configured workspace.")
    return workspaces


def _claim_link(api, provider):
    args = {"what": provider}
    if provider == "github":
        args["choose"] = {"replace": "secret"}
    try:
        result = api.owner_mcp.call("connect", args)
        links = [step["link"] for step in result["next"] if step.get("by") == "person" and "link" in step]
        url = urlsplit(links[0]) if len(links) == 1 else None
    except Exception:
        raise Failure(f"{provider} owner connect did not return a usable claim.") from None
    require(url is not None and CLAIM_PATH.fullmatch(url.path) and not url.query and not url.fragment,
            f"{provider} owner connect did not return exactly one credential claim.")
    return links[0]


def _claim(api, provider, fields):
    link = _claim_link(api, provider)
    page = _request(api, "GET", link, f"{provider} credential claim form")
    csrf = CSRF.search(page.text)
    require(csrf is not None, f"{provider} credential claim form did not include CSRF.")
    form = {**fields, "csrf": csrf[1]}
    if 'name="owner_key"' in page.text:
        form["owner_key"] = api.owner
    response = _request(api, "POST", link, f"{provider} credential claim", data=form)
    require(all(value not in response.text for value in form.values()), f"{provider} claim echoed a fixture value.")
    _request(api, "POST", link, f"{provider} claim replay", expected=410, data=form)


def seed(api) -> dict:
    _loopback(api)
    status = _status(api)
    missing = {provider: _missing(status, provider) for provider in PROVIDERS}
    require(all(missing[provider] for provider in PROVIDERS), "Credential fixtures require unset provider credentials.")
    workspace, = _slack_workspaces(status)

    slack = {}
    for name in missing["slack"]:
        kind = name.removesuffix("_TOKEN").rsplit("_", 1)[-1]
        require(name.endswith("_TOKEN") and kind in SLACK_PREFIX, "Slack fixture needs BOT, USER or APP token fields.")
        slack[name] = SLACK_PREFIX[kind] + secrets.token_urlsafe(24)
    _claim(api, "slack", slack if len(slack) > 1 else {"token": next(iter(slack.values()))})
    _claim(api, "discord", {"token": ".".join(secrets.token_urlsafe(size) for size in (16, 8, 24))})
    _claim(api, "telegram", {"token": f"123456789:{secrets.token_urlsafe(32)}"})
    github = secrets.token_urlsafe(32)
    _claim(api, "github", {"token": github})
    return {"labels": missing, "slack_workspace": workspace,
            "github_ping_signature": "sha256=" + hmac.digest(github.encode(), PING_BODY, "sha256").hex()}


def _verify_provider(status, state, provider):
    require(not _missing(status, provider), f"{provider} still reports missing credentials after restart.")
    if provider == "slack":
        workspace = _slack_workspaces(status).get(state.get("slack_workspace"))
        require(isinstance(workspace, dict) and workspace.get("missing_env") == [],
                "Slack did not load the stored workspace tokens.")
    elif provider == "github":
        block = status["blocks"].get(provider)
        require(isinstance(block, dict) and block.get("secret_present") is True,
                "GitHub did not load its stored webhook secret.")
    elif provider in ("discord", "telegram"):
        block = status["destinations"].get(provider)
        setup = block.get("setup") if isinstance(block, dict) else None
        require(isinstance(setup, dict) and setup.get("token_source") == "stored",
                f"{provider} did not read its stored bot token.")
    return True


def _verify_inventory(api, state):
    label = "Owner credential inventory"
    inventory = _json(_request(api, "GET", "/api/tokens", label), label)
    stored = inventory.get("stored")
    require(isinstance(stored, list), "Owner credential inventory omitted stored entries.")
    for provider, labels in state["labels"].items():
        present = {item.get("label") for item in stored if isinstance(item, dict) and item.get("kind") == provider}
        require(present.issuperset(labels), f"{provider} entries are missing from the owner credential inventory.")
    return True


def _verify_ping(api, state):
    signature = state.get("github_ping_signature")
    require(isinstance(signature, str) and re.fullmatch(r"sha256=[a-f0-9]{64}", signature),
            "GitHub fixture ping signature is missing.")
    label = "GitHub fixture signed ping"
    response = _request(api, "POST", "/github/webhook", label, use_cookie=False, content=PING_BODY,
                        headers={"X-GitHub-Event": "ping", "X-Hub-Signature-256": signature})
    require(_json(response, label) == {"ok": True, "zen": "upgrade fixture"},
            "GitHub did not acknowledge the signed fixture ping.")
    return True


def verify(api, state: dict, check):
    _loopback(api)
    status = check("owner credential status is readable", lambda: _status(api))
    if status is not None:
        for provider in PROVIDERS:
            check(f"{provider} credential decrypts after restart", lambda provider=provider: _verify_provider(status, state, provider))
    check("owner inventory retains the configured credentials", lambda: _verify_inventory(api, state))
    check("github verifies the original webhook credential", lambda: _verify_ping(api, state))
