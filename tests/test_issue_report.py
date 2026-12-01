import logging
from urllib.parse import parse_qs, urlsplit

import pytest

from conftest import OWNER, PUBLIC, STATIC_KEY, call, default_env, payload
from switchboard import issue_report
from switchboard.issue_report import (LogTail, URL_LIMIT, build_report, clean_fields, diagnostics, install_method, redact)

FAKE = {
    "openai": "sk-proj-" + "a1" * 12,
    "anthropic": "sk-ant-api03-" + "b2" * 12,
    "github": "ghp_" + "c3" * 12,
    "slack": "xoxb-1234567890-" + "d4" * 8,
    "telegram": "123456789:" + "AAe5" * 9,
    "jwt": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlMTIzNDU2",
    "hex": "f0" * 32,
}


@pytest.mark.parametrize("name", sorted(FAKE))
def test_redact_removes_known_token_shapes(name):
    out = redact(f"value {FAKE[name]} end", home="/home/fixture")
    assert FAKE[name] not in out and "[redacted]" in out and out.startswith("value ") and out.endswith(" end")


@pytest.mark.parametrize("text, expected", [
    ("Authorization: Bearer abcdefgh12345678", "[redacted]"),
    ("https://swb.test/oauth/callback?code=Q7x9&state=s1", "code=[redacted]&state=[redacted]"),
    ("api_key=hunter2", "api_key=[redacted]"),
    ('{"client_secret": "shh"}', '"client_secret": "[redacted]"'),
    ("https://user:pw@db.test/x", "https://[redacted]@db.test/x"),
    ("mail ada@example.com", "mail [email]"),
    ("call +1 (415) 555-0134", "call [phone]"),
    ("/home/fixture/swb/data", "~/swb/data"),
    ("/Users/someone/Library/x", "~/Library/x"),
    ("C:\\Users\\someone\\swb", "~\\swb"),
])
def test_redact_rules(text, expected):
    assert expected in redact(text, home="/home/fixture")


@pytest.mark.parametrize("text", ["SwB 1.1.1+abc1234", "2026-11-30 19:24:51,123 WARNING switchboard.slack reconnect",
                                  "port 8080", "block slack degraded", "state online"])
def test_redact_keeps_ordinary_facts(text):
    assert redact(text, home="/home/fixture") == text


def test_log_tail_redacts_and_cuts_quoted_text():
    tail = LogTail(size=3)
    logger = logging.getLogger("switchboard.fixture")
    logger.addHandler(tail)
    try:
        logger.warning("send failed for 'a private message body that is long enough' token=%s", "abc123")
        logger.info("ignored")
        for n in range(4):
            logger.error("error %d", n)
    finally:
        logger.removeHandler(tail)
    assert len(tail.lines) == 3 and tail.lines[-1].endswith("error 3")
    logger.addHandler(tail)
    try:
        logger.warning("send failed for 'a private message body that is long enough' token=%s", "abc123")
    finally:
        logger.removeHandler(tail)
    assert "private message" not in tail.lines[-1] and "token=[redacted]" in tail.lines[-1]


@pytest.mark.parametrize("env, expected", [({"SWB_DEPLOY_PLATFORM": "fly"}, "Fly"), ({"SWB_DEPLOY_PLATFORM": "render"}, "Render"),
                                           ({"SWB_DEPLOY_PLATFORM": "railway"}, "Railway"), ({"SWB_DEPLOY_PLATFORM": "compose"}, "Docker")])
def test_install_method_from_platform(env, expected):
    assert install_method(env) == expected


@pytest.mark.parametrize("prefix, expected", [("/home/u/.local/pipx/venvs/swb-one", "pipx"),
                                              ("/home/u/.cache/uv/archive-v0/abc", "uvx"),
                                              ("/home/u/.local/share/uv/tools/swb-one", "uv tool")])
def test_install_method_from_prefix(monkeypatch, prefix, expected):
    monkeypatch.setattr(issue_report.sys, "prefix", prefix)
    monkeypatch.setattr(issue_report.Path, "exists", lambda self: False)
    assert install_method({}) == expected


def _diag(logs):
    return {"fields": {"version": "1.1.1", "install_method": "uvx", "os": "Linux", "deployment": "local", "agent": "owner"},
            "lines": ["SwB 1.1.1", "Install uvx"], "logs": logs}


def owner_headers(client):
    csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
    return {**OWNER, "Origin": PUBLIC, "X-CSRF-Token": csrf}


def _params(url):
    parts = urlsplit(url)
    assert f"{parts.scheme}://{parts.netloc}{parts.path}" == "https://github.com/ZhehanZhang/SwB/issues/new"
    return {k: v[0] for k, v in parse_qs(parts.query).items()}


def test_url_uses_issue_form_field_ids():
    fields = clean_fields({"title": "Slack stops", "summary": "s", "what_happened": "w", "expected": "e", "steps": "1", "notes": "n"})
    out = build_report(fields, _diag(["2026-11-30 WARNING x"]), drafted_by="claude-code")
    q = _params(out["url"])
    assert q["template"] == "bug_report.yml" and q["title"] == "Slack stops"
    assert q["what_happened"] == "w\n\nn" and q["expected"] == "e" and q["steps"] == "1"
    assert q["version"] == "1.1.1" and q["install_method"] == "uvx" and q["deployment"] == "local"
    assert q["diagnostics"].startswith("SwB 1.1.1\nInstall uvx\n\nLog\n2026-11-30 WARNING x")
    assert q["diagnostics"].endswith("Report drafted by claude-code")
    assert out["trimmed"] is False


def test_url_trims_logs_first_and_stays_under_the_limit():
    logs = [f"2026-11-30 19:00:{n:02d} WARNING switchboard.fixture line {n} " + "x" * 120 for n in range(60)]
    fields = clean_fields({"title": "t", "summary": "s", "what_happened": "short", "expected": "e"})
    out = build_report(fields, _diag(logs))
    assert len(out["url"]) <= URL_LIMIT and out["trimmed"] is True
    q = _params(out["url"])
    assert q["what_happened"] == "short" and "line 59" in q["diagnostics"] and "line 0 " not in q["diagnostics"]
    assert "line 0 " in out["diagnostics"]


def test_url_cuts_long_text_when_logs_are_gone():
    fields = clean_fields({"title": "t", "summary": "s", "what_happened": "w" * 4000, "steps": "s" * 4000, "expected": "e"})
    out = build_report(fields, _diag([]))
    assert len(out["url"]) <= URL_LIMIT and out["trimmed"] is True
    assert out["fields"]["what_happened"].endswith("…")


def test_owner_api_builds_a_redacted_report(make):
    core, client = make()
    write = owner_headers(client)
    assert client.get("/api/issue-report").status_code == 401
    assert client.get("/api/issue-report", headers={"Authorization": f"Bearer {STATIC_KEY}"}).status_code == 401
    got = client.get("/api/issue-report?notice=owner-delivery", headers=OWNER).json()
    assert got["repo_url"] == "https://github.com/ZhehanZhang/SwB" and got["drafts"] == []
    assert "Notices owner-delivery" in got["diagnostics"]["text"] and got["diagnostics"]["fields"]["agent"].startswith("owner")
    out = client.post("/api/issue-report/url", headers=write, json={
        "title": "Bug", "what_happened": "My key ghp_" + "c3" * 12 + " leaked to ada@example.com", "expected": "e"}).json()
    q = _params(out["url"])
    assert "ghp_" not in out["url"] and "ada@" not in out["url"] and "[redacted]" in q["what_happened"]
    assert out["fields"]["what_happened"] == q["what_happened"]
    assert client.post("/api/issue-report/url", headers=write, json={"draft_id": "ir_missing"}).status_code == 404


def test_mcp_tool_saves_a_draft_the_owner_reviews(make):
    core, client = make()
    out = payload(call(client, STATIC_KEY, "report_issue", {
        "title": "Inbox stays empty", "what_happened": "inbox returns zero items, token=abc", "expected": "my message",
        "steps": "send\ninbox", "notice": "agent:fixture"}))
    write = owner_headers(client)
    q = _params(out["issue_url"])
    assert q["title"] == "Inbox stays empty" and q["summary"] == "Inbox stays empty" and "token=[redacted]" in q["what_happened"]
    assert out["review_url"].endswith(f"/settings?report={out['draft_id']}") and "issue_url" in out["next"]
    assert len(out["issue_url"]) <= URL_LIMIT and "Report drafted by" in q["diagnostics"]
    drafts = client.get("/api/issue-report", headers=OWNER).json()["drafts"]
    assert [d["id"] for d in drafts] == [out["draft_id"]] and drafts[0]["notice"] == "agent:fixture"
    url = client.post("/api/issue-report/url", headers=write, json={**{k: drafts[0][k] for k in ("title", "what_happened", "expected")},
                                                                   "draft_id": out["draft_id"]}).json()["url"]
    assert "Report drafted by" in _params(url)["diagnostics"]
    assert client.post(f"/api/issue-report/drafts/{out['draft_id']}/close", headers=write).status_code == 204
    assert client.get("/api/issue-report", headers=OWNER).json()["drafts"] == []
    assert client.post(f"/api/issue-report/drafts/{out['draft_id']}/close", headers=write).status_code == 404


def test_diagnostics_hold_no_secrets(make):
    owner_key = "f" * 64
    core, _ = make(env={**default_env(), "SWB_DEPLOY_PLATFORM": "fly", "FLY_APP_NAME": "fixture", "SWITCHBOARD_KEY_OWNER": owner_key})
    diag = diagnostics(core, logs=[])
    text = "\n".join(diag["lines"])
    assert owner_key not in text and STATIC_KEY not in text and diag["fields"]["install_method"] == "Fly"
    assert diag["fields"]["deployment"].startswith("server")
