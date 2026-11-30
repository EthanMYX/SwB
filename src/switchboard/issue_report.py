"""Agentic issue reports: a redacted draft plus a prefilled GitHub issue URL. SwB never files the issue itself."""

from __future__ import annotations

import json
import logging
import platform
import re
import sys
from collections import deque
from collections.abc import Mapping
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import urlencode, urlsplit

from .api_about import release_version
from .deployment import PLATFORM
from .env import env_value
from .store import new_id

if TYPE_CHECKING:
    from .auth import Principal
    from .core import Switchboard

REPO_URL = "https://github.com/ZhehanZhang/SwB"
NEW_ISSUE_URL = f"{REPO_URL}/issues/new"
TEMPLATE = "bug_report.yml"
URL_LIMIT = 8000
FIELD_LIMIT = 4000
LOG_LINES = 40
DRAFT_LIMIT = 20
TEXT_FIELDS = ("title", "summary", "what_happened", "expected", "steps", "notes")

_PLATFORMS = {"fly": "Fly", "render": "Render", "railway": "Railway", "koyeb": "Koyeb", "compose": "Docker"}
_TUNNEL_HOSTS = ("trycloudflare.com", "ts.net")
_LOOPBACK = {"localhost", "::1", "0.0.0.0"}

_SECRET_KEY = r"[\w.-]*(?:token|secret|passw(?:or)?d|api[_-]?key|apikey|auth|oauth|cookie|session|credential|private[_-]?key|signature)[\w.-]*"
_QUERY_KEY = r"[\w.-]*(?:token|secret|passw(?:or)?d|key|auth|code|state|sig|signature|session|ticket|nonce)[\w.-]*"
_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S), "[private key]"),
    (re.compile(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}"), r"\1 [redacted]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"), "[redacted]"),
    (re.compile(r"\b(?:sk|pk|rk)-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}"), "[redacted]"),
    (re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,})"), "[redacted]"),
    (re.compile(r"\bxox[abposr]-[A-Za-z0-9-]{10,}|\bxapp-[A-Za-z0-9-]{10,}"), "[redacted]"),
    (re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}"), "[redacted]"),
    (re.compile(r"\b\d{6,12}:[A-Za-z0-9_-]{30,}\b"), "[redacted]"),
    (re.compile(rf"(?i)([?&;]{_QUERY_KEY}=)[^&#\s\"']+"), r"\1[redacted]"),
    (re.compile(rf"(?i)(\"{_SECRET_KEY}\"\s*:\s*\")[^\"]*"), r"\1[redacted]"),
    (re.compile(rf"(?i)(\b{_SECRET_KEY}\s*[=:]\s*[\"']?)(?!\[redacted\])[^\s\"',;&]+"), r"\1[redacted]"),
    (re.compile(r"(?i)\b([a-z][a-z0-9+.-]*://)[^\s/:@]+:[^\s/@]+@"), r"\1[redacted]@"),
    (re.compile(r"\b[0-9a-fA-F]{32,}\b"), "[redacted]"),
    (re.compile(r"(?<![\w/+=-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{40,}(?![\w/+=-])"), "[redacted]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[email]"),
)
_PHONE = re.compile(r"(?<![\w.:/-])\+?\(?\d[\d\s().-]{7,}\d(?![\w.:/-])")
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}|\d{2}:\d{2}")
_HOME = re.compile(r"(?:/Users|/home|[A-Za-z]:\\Users)[/\\][^/\\\s\"']+")
_QUOTED = re.compile(r"(['\"])(?:(?!\1).){25,}?\1")


def _phone(match: re.Match[str]) -> str:
    text = match.group(0)
    digits = sum(c.isdigit() for c in text)
    return "[phone]" if 9 <= digits <= 15 and not _DATE.search(text) else text


def redact(text: str, *, home: str | None = None) -> str:
    """Remove secrets, contact details and home paths from text that leaves this machine."""
    if not text:
        return ""
    home = str(Path.home()) if home is None else home
    if len(home) > 1:
        text = text.replace(home, "~")
    text = _HOME.sub("~", text)
    for pattern, repl in _PATTERNS:
        text = pattern.sub(repl, text)
    return _PHONE.sub(_phone, text)


class LogTail(logging.Handler):
    """Keep the newest warnings and errors, redacted, for issue reports. Quoted text, such as message bodies, is cut."""

    def __init__(self, size: int = 200) -> None:
        super().__init__(logging.WARNING)
        self.lines: deque[str] = deque(maxlen=size)
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))

    def emit(self, record: logging.LogRecord) -> None:
        try:
            line = (self.format(record).splitlines() or [""])[0]
        except Exception:  # noqa: BLE001 - a log handler must never raise
            return
        self.lines.append(redact(_QUOTED.sub(r"\1…\1", line))[:300])


LOG_TAIL = LogTail()


def install_log_tail() -> None:
    root = logging.getLogger()
    if LOG_TAIL not in root.handlers:
        root.addHandler(LOG_TAIL)


def install_method(env: Mapping[str, str]) -> str:
    if name := env_value(env, PLATFORM):
        return _PLATFORMS.get(name, name)
    if Path("/.dockerenv").exists():
        return "Docker"
    prefix = sys.prefix.replace("\\", "/")
    if "/pipx/" in prefix:
        return "pipx"
    if "/archive-v" in prefix or "/uv/cache/" in prefix or "/builds-v" in prefix:
        return "uvx"
    if "/uv/tools/" in prefix:
        return "uv tool"
    if (Path(__file__).resolve().parents[2] / ".git").exists():
        return "source"
    return "pip"


def deployment(core: Switchboard) -> tuple[str, str | None]:
    host = urlsplit(core.cfg.public_url or "").hostname
    if env_value(core.cfg.env, PLATFORM):
        return "server", host
    if not host or host in _LOOPBACK or host.startswith("127."):
        return "local", None
    if host.endswith(_TUNNEL_HOSTS):
        return "tunnel", host
    return "server", host


def client_agent(p: Principal | None, user_agent: str | None) -> str:
    name = p.routing_identity if p is not None else "owner"
    agent = redact((user_agent or "").strip())[:80]
    return f"{name} ({agent})" if agent else name


def diagnostics(core: Switchboard, p: Principal | None = None, *, user_agent: str | None = None,
                notice: str | None = None, logs: list[str] | None = None) -> dict[str, Any]:
    """Facts SwB adds to every report. Each value is redacted and safe to show the owner and send to GitHub."""
    version = release_version(core.cfg.env) or "unknown"
    deploy, host = deployment(core)
    blocks = [f"{name} {'online' if block.online else 'offline'}{' degraded' if block.problems() else ''}"
              for name, block in sorted(core.visible_blocks().items())]
    owner = p is None or p.is_memory_owner
    notices = [n["key"] for n in core.owner_notices()] if owner else []
    notices += [n["key"] for n in core.agent_notices() if owner or n["agent"] == p.routing_identity]
    if notice and notice not in notices:
        notices.insert(0, notice)
    agent = client_agent(p, user_agent)
    fields = {
        "version": version,
        "install_method": install_method(core.cfg.env),
        "os": f"{platform.system()} {platform.release()} {platform.machine()}, Python {platform.python_version()}",
        "deployment": deploy + (f" ({host})" if host else ""),
        "agent": agent,
    }
    lines = [
        f"SwB {version}",
        f"Install {fields['install_method']}",
        f"OS {fields['os']}",
        f"Deployment {fields['deployment']}",
        f"Agent {agent}",
        f"Blocks {', '.join(blocks) or 'none'}",
        f"Notices {', '.join(redact(n) for n in notices[:10]) or 'none'}",
    ]
    tail = list(LOG_TAIL.lines)[-LOG_LINES:] if logs is None else logs
    return {"fields": fields, "lines": lines, "logs": tail}


def diagnostics_text(diag: dict[str, Any], logs: list[str] | None = None) -> str:
    logs = diag["logs"] if logs is None else logs
    return "\n".join([*diag["lines"], *(["", "Log", *logs] if logs else [])])


def clean_fields(raw: Mapping[str, Any]) -> dict[str, str]:
    return {k: redact(str(raw.get(k) or "").strip())[:FIELD_LIMIT] for k in TEXT_FIELDS}


def _url(fields: dict[str, str], diag: dict[str, Any], text: str, drafted_by: str | None) -> str:
    happened = "\n\n".join(x for x in (fields["what_happened"], fields["notes"]) if x)
    if drafted_by:
        text = f"{text}\n\nReport drafted by {drafted_by}"
    params = {
        "template": TEMPLATE,
        "title": fields["title"] or fields["summary"][:80],
        "summary": fields["summary"],
        "what_happened": happened,
        "expected": fields["expected"],
        "steps": fields["steps"],
        **diag["fields"],
        "diagnostics": text,
    }
    return f"{NEW_ISSUE_URL}?{urlencode({k: v for k, v in params.items() if v})}"


def _cut(text: str, n: int) -> str:
    return text if len(text) <= n else text[:max(0, n - 1)].rstrip() + "…"


def build_report(fields: dict[str, str], diag: dict[str, Any], *, drafted_by: str | None = None,
                 limit: int = URL_LIMIT) -> dict[str, Any]:
    """The prefilled issue URL, kept under limit by trimming the log tail first, then the longest text."""
    full = diagnostics_text(diag)
    sent, logs, text = dict(fields), list(diag["logs"]), full
    url = _url(sent, diag, text, drafted_by)
    while len(url) > limit and logs:
        logs = logs[max(1, len(logs) // 4):]
        text = diagnostics_text(diag, logs)
        url = _url(sent, diag, text, drafted_by)
    while len(url) > limit:
        key = max(("diagnostics", *TEXT_FIELDS[1:]), key=lambda k: len(text if k == "diagnostics" else sent[k]))
        current = text if key == "diagnostics" else sent[key]
        if len(current) < 40:
            break
        if key == "diagnostics":
            text = _cut(current, int(len(current) * 0.8))
        else:
            sent[key] = _cut(current, int(len(current) * 0.8))
        url = _url(sent, diag, text, drafted_by)
    return {"url": url, "trimmed": text != full or sent != fields, "diagnostics": full, "fields": sent}


def save_draft(core: Switchboard, agent: str, fields: dict[str, str], notice: str | None) -> str:
    draft_id = new_id("ir")
    data = json.dumps({**fields, "notice": notice})

    def write(db: Any) -> None:
        db.execute("INSERT INTO issue_drafts(id, agent, data, at, active) VALUES (?,?,?,?,1)", (draft_id, agent, data, core.clock()))
        db.execute("UPDATE issue_drafts SET active = 0 WHERE active = 1 AND id NOT IN "
                   "(SELECT id FROM issue_drafts WHERE active = 1 ORDER BY at DESC LIMIT ?)", (DRAFT_LIMIT,))

    core.store.tx(write)
    return draft_id


def drafts(core: Switchboard) -> list[dict[str, Any]]:
    rows = core.store.q("SELECT id, agent, data, at FROM issue_drafts WHERE active = 1 ORDER BY at DESC")
    return [{"id": r["id"], "agent": r["agent"], "created_at": r["at"], **json.loads(r["data"])} for r in rows]


def find_draft(core: Switchboard, draft_id: str) -> dict[str, Any] | None:
    row = core.store.one("SELECT id, agent, data, at FROM issue_drafts WHERE id = ? AND active = 1", (draft_id,))
    return {"id": row["id"], "agent": row["agent"], "created_at": row["at"], **json.loads(row["data"])} if row else None


def close_draft(core: Switchboard, draft_id: str) -> bool:
    return core.store.n("UPDATE issue_drafts SET active = 0 WHERE id = ? AND active = 1", (draft_id,)) > 0


def report(core: Switchboard, p: Principal | None, raw: Mapping[str, Any], *, user_agent: str | None = None,
           drafted_by: str | None = None) -> dict[str, Any]:
    fields = clean_fields(raw)
    notice = redact(str(raw.get("notice") or "").strip())[:200] or None
    diag = diagnostics(core, p, user_agent=user_agent, notice=notice)
    return {**build_report(fields, diag, drafted_by=drafted_by), "notice": notice}
