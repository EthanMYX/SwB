import json
import re
from functools import partial

from conftest import CAPTAIN, CAPTAIN2, CAPTAIN2_NAME, CAPY_KEY, PUBLIC, STATIC_KEY, base_config, default_env
from test_api_read import get

from switchboard.trust import frame_sender


def assert_message(row, field, text, key, **args):
    assert (row[field], row[f"{field}_key"], row[f"{field}_args"]) == (text, key, args)


def test_board_routes_require_the_owner(make):
    _, client = make()
    for path in ("/api/board", "/api/board/projects/test", "/api/projects/test"):
        for headers in ({}, {"Authorization": f"Bearer {STATIC_KEY}"}):
            response = client.get(path, headers=headers)
            assert response.status_code == 401
            assert response.json() == {"error": "signed_out"}
            assert response.headers["cache-control"] == "no-store"


def test_projects_detail_url_uses_the_existing_project_read_model(make):
    core, client = make()
    core.projects.create(slug="demo", name="Demo")
    detail = get(client, "/projects/demo")
    assert detail["project"]["slug"] == "demo" and detail["project"]["name"] == "Demo"
    assert detail == get(client, "/board/projects/demo")
    assert get(client, "/projects/missing", status=404) == {"error": "project not found"}


def test_board_session_placements_preserve_display_identity(make, monkeypatch):
    core, client = make()
    companion = "cmp_" + "1" * 24
    remote = "conductor:session:abc123"
    local = f"local:session:{companion}:claude-code:review"
    unrelated = f"local:session:{companion}:chatgpt:other"

    async def targets():
        return [
            {"address": remote, "block": "conductor", "kind": "session", "id": "abc123",
             "name": "Release review", "persona": {"id": "conductor"}},
            {"address": local, "block": "local", "kind": "session", "id": f"{companion}:claude-code:review",
             "harness": "claude-code", "agent": "claude-code", "state": "idle",
             "name": frame_sender("Code review", None, companion, "local session")[1],
             "detail": frame_sender("ade: orca", None, companion, "local session")[1]},
            {"address": unrelated, "block": "local", "kind": "session", "id": "other", "harness": "chatgpt",
             "name": frame_sender("https://example.test", None, companion, "local session")[1],
             "detail": frame_sender("untrusted\ncontent", None, companion, "local session")[1]},
        ]

    monkeypatch.setattr(core, "targets", targets)

    sessions = {row["id"]: row for row in get(client, "/board")["unassigned"]}
    assert sessions[remote]["label"] == "Release review"
    assert sessions[remote]["kind"] == "conductor"
    assert sessions[remote]["detail"] is None
    assert sessions[remote]["session"] == {"harness": None, "detail": None}
    assert sessions[local]["label"] == "Code review"
    assert sessions[local]["kind"] == "claude-code"
    assert_message(sessions[local], "detail", "idle", "inbox.status.idle")
    assert sessions[local]["session"] == {"harness": "claude-code", "detail": "ade: orca"}
    assert sessions[unrelated]["label"] == "other"
    assert sessions[unrelated]["kind"] == "local"
    assert sessions[unrelated]["session"]["detail"] is None


def test_board_uses_project_scoped_placements_and_real_counts(make, capy):
    private = "private-fixture-data"
    capy.captains.append({"id": "jam_UNPATCHED", "name": "Another Captain"})
    capy.captains[0].update(name=None, title=None)
    capy.captains.append({"id": "jam_NAMED", "name": "Captain"})
    config = base_config(version=2, turn_cap=8, blocks={
        "mcp": {}, "capy": {},
        "slack": {
            "workspaces": {"team": {"team_id": "T0123ABCD", "intake": "poll", "watched": ["#dev", "#general"],
                                    "identities": {"bot": {"token_env": "FAKE_SLACK_TOKEN"}}}},
            "channel_projects": {"team": {"#dev": "context"}},
        },
        "github": {
            "sinks": {"testing": {"url": f"https://example.test/{private}"}},
            "routes": {"owner/one": ["testing"], "owner/three": ["testing"], "other/*": ["testing"]},
        },
    })
    core, client = make(config, env=default_env())
    project = core.projects.create(slug="context", name="Context", links={
        "repos": ["OWNER/ONE", "owner/two", "other/four"], "claude_project": 'Research "Q4"',
    })
    core.projects.create(slug="other", name="Other")
    core.projects.create(slug="old", name="Old")
    core.projects.update("old", archived=True)
    route = core.routes.set(destination="capy", agent="codex", project="context", target={"captain": CAPTAIN, "token": private},
                            defaults={"secret": private, "delivery": "Slack listen mode"}, allow_override=True, note=private,
                            by="admin:owner@example.test")
    core.routes.set(destination="capy", agent=None, project=None, target={"captain": CAPTAIN2},
                    defaults=None, allow_override=True, note="", by="config")

    core.memory.write(source="codex", scope=project.scope, namespace="notes", title="Build", key="build", body=private)
    deleted = core.memory.write(source="codex", scope=project.scope, namespace="notes", title="Deleted", key="deleted", body=private)
    core.memory.delete(source="codex", id=deleted["id"])
    core.memory.write(source="codex", scope="project:other", namespace="notes", title="Unrelated", key="unrelated", body=private)
    handle = core.inbox.open_handle(owner="codex", destination="capy", ref="jam_THREADEXAMPLE", project=project.slug,
                                    title="Build the UI", meta={"token": private}, target=f"capy:captain:{CAPTAIN}")
    closed = core.inbox.open_handle(owner="codex", destination="capy", ref="jam_CLOSED", project=project.slug,
                                    title="Closed conversation", meta={})
    core.inbox.update_handle(closed, open=False)
    for _ in range(7):
        core.inbox.open_handle(owner="codex", destination="mailbox", ref="gemini", project="other", title=None, meta={})

    connection = core.connections.mint(agent="claude-code", project=project.slug, client="Laptop", by="owner")
    key = core.connections.redeem(connection["code"])
    core.connections.redeem(core.connections.mint(agent="gemini", project=None, client=None, by="owner")["code"])
    revoked = core.connections.redeem(core.connections.mint(agent="grok", project=project.slug, client=None, by="owner")["code"])
    core.connections.revoke(key_id=revoked["key_id"])
    for action, target, ref in (
        ("route_set", "codex/context", None), ("route_remove", "*/other", None),
        ("connect_redeem", key["key_id"], None), ("reply", None, handle),
    ):
        core.audit.record(origin="mcp", source="codex", client=private, destination="capy", action=action, outcome="ok",
                          target=target, ref=ref, excerpt=private, title=private, detail=private)

    board = get(client, "/board")
    assert board["runtime"]["mcp_url"] == f"{PUBLIC}/mcp"
    assert board["runtime"]["online"] and board["runtime"]["host"] and board["runtime"]["version"]
    assert board["runtime"]["uptime_seconds"] >= 0
    assert [p["slug"] for p in board["projects"]] == ["context", "other"]
    [context, other] = board["projects"]
    assert (context["turn_cap"], context["memory_count"], context["open_count"]) == (8, 1, 1)
    assert (other["memory_count"], other["open_count"]) == (1, 7)
    assert [(row["label"], row["kind"]) for row in context["sources"]] == [("#dev", "slack"), ("2 repos", "github")]
    slack, github = context["sources"]
    assert slack["detail"] == "team" and "detail_key" not in slack and "label_key" not in slack
    assert_message(github, "label", "2 repos", "server.board.repoCount.other", count=2)
    assert github["detail"] == "other/four, owner/one" and "detail_key" not in github
    assert other["sources"] == [] and other["agents"] == []
    unassigned = {row["label"] for row in board["unassigned"]}
    assert unassigned >= {"#general", "owner/three", "Gemini", "Another Captain"}
    assert CAPTAIN2_NAME not in unassigned
    named_captain = next(row for row in board["unassigned"] if row["id"] == "capy:captain:jam_NAMED")
    assert named_captain["label"] == "Captain" and "label_key" not in named_captain
    assert [(row["label"], row["role"], row["by"]["label"]) for row in context["agents"]] == [
        ("Captain", "captain", "Owner"), ("Claude Code", "MCP client", "Owner"),
    ]
    captain, mcp = context["agents"]
    assert_message(captain, "role", "captain", "server.board.role.captain")
    assert_message(captain, "state", "on", "project.routeStatus.available")
    assert_message(mcp, "role", "MCP client", "server.board.role.mcpClient")
    assert "label_key" not in mcp and "state_key" not in mcp

    details = get(client, "/board/projects/context")
    assert details["claude_project"] == 'Research "Q4"'
    [placement] = details["routes"]
    assert placement["id"] == str(route.id) and placement["from"]["label"] == "Codex"
    assert placement["to"]["label"] == "Captain" and placement["by"]["label"] == "Owner"
    assert_message(placement["to"], "label", "Captain", "server.display.captain")
    assert_message(placement["by"], "label", "Owner", "connections.owner")
    assert_message(placement, "state", "on", "project.routeStatus.available")
    assert placement["delivery"] == "Slack listen mode" and "delivery_key" not in placement
    assert placement["by"]["identity"] == {"kind": "owner"}
    assert [item["handle"] for item in details["conversations"]] == [handle]
    [conversation] = details["conversations"]
    assert_message(conversation["endpoint"], "label", "Captain", "server.display.captain")
    assert conversation["title"] == "Build the UI" and "title_key" not in conversation
    assert [item["action"] for item in details["history"]] == ["reply", "connect_redeem", "route_set"]
    assert [item["key"] for item in details["memory"]] == ["build"]
    assert get(client, "/board/projects/old")["project"]["archived"]
    assert get(client, "/board/projects/not-present", status=404) == {"error": "project not found"}
    combined = json.dumps((board, details))
    assert all(value not in combined for value in (private, CAPY_KEY, STATIC_KEY, key["key"], connection["code"], "owner@example.test"))


def test_project_listen_and_reply_paths_require_real_wiring(make):
    config = base_config(version=2, blocks={
        "mcp": {}, "claude-routine": {},
        "slack": {
            "workspaces": {"team": {"team_id": "T0123ABCD", "intake": "poll", "watched": ["#eng"],
                                    "identities": {"bot": {"token_env": "FAKE_SLACK_TOKEN"}}}},
            "channel_projects": {"team": {"#listen": "context", "#eng": "context"}},
            "listen_channels": {"team": ["#listen", "#unmapped"]},
        },
    })
    core, client = make(config)
    core.projects.create(slug="context", name="Context")
    token = "sk-ant-oat01-" + "s" * 35
    client.portal.call(partial(core.blocks["claude-routine"].add, fire="trig_CONTEXT", token=token, project="context",
                               name="claude-context", agent="claude", actor="owner", title="Linked Claude Project"))
    target = "claude-routine:routine:claude-context"
    handle = core.inbox.open_handle(owner="slack", destination="claude-routine", ref="trig_CONTEXT", project="context",
                                    title="Reply to Slack", meta={}, target=target)
    core.slack.store.add_relay(handle, "team", "C0123ENG", "100.02", "claude-context")
    core.audit.record(origin="mcp", source="config", client="", destination="claude-routine", action="reply", outcome="ok", ref=handle)

    data = get(client, "/board/projects/context")
    assert data["claude_project"] == "Linked Claude Project"
    assert [(r["from"]["label"], r["to"]["label"], r["direction"], r["delivery"]) for r in data["routes"]] == [
        ("#listen", "claude-context", "route", "Slack listen mode"),
        ("claude-context", "C0123ENG", "reply", "Slack thread reply"),
    ]
    listen, reply = data["routes"]
    assert_message(listen, "delivery", "Slack listen mode", "server.board.slackListen")
    assert_message(reply, "delivery", "Slack thread reply", "server.board.slackReply")
    assert_message(listen["to"], "role", "primary routine", "server.board.role.primaryRoutine")
    assert_message(listen["by"], "label", "Config", "server.board.config")
    assert listen["by"]["identity"] == {"kind": "service", "name": "Config", "name_key": "server.board.config"}
    assert_message(listen, "state", "off", "project.routeStatus.unavailable")
    assert "state_key" not in reply
    [event] = data["history"]
    assert_message(event, "destination", "Claude routines", "server.board.block.claudeRoutines")
    assert token not in json.dumps(data)


def test_board_keys_generated_sources_and_session_detail_without_changing_configured_labels(make, monkeypatch):
    config = base_config(version=2, blocks={
        "mcp": {}, "capy": {},
        "slack": {"workspaces": {"team": {"team_id": "T0123ABCD", "intake": "socket", "app_token_env": "FAKE_APP_TOKEN",
                                         "identities": {"bot": {"token_env": "FAKE_SLACK_TOKEN"}}}}},
        "github": {
            "sinks": {"testing": {"url": "https://example.test/sink"}},
            "routes": {"owner/one": ["testing"]},
        },
    })
    core, client = make(config)
    core.projects.create(slug="context", name="Context", links={"repos": ["owner/one"]})
    core.routes.set(destination="capy", agent=None, project="context", target={"thread": "jam_UNKNOWN"},
                    defaults=None, allow_override=False, note="", by="config")
    targets = core.targets

    async def with_session():
        return [*await targets(), {"address": "local:session:example", "block": "local", "kind": "session",
                                  "name": "Config", "agent": "codex", "state": "blocked"}]

    monkeypatch.setattr(core, "targets", with_session)
    board = get(client, "/board")
    [repo] = board["projects"][0]["sources"]
    assert_message(repo, "label", "1 repo", "server.board.repoCount.one", count=1)
    dm = next(item for item in board["unassigned"] if item["id"] == "slack:team:dm")
    assert_message(dm, "label", "direct messages", "server.board.directMessages")
    assert_message(dm, "short_label", "DMs", "server.board.directMessagesShort")
    session = next(item for item in board["unassigned"] if item["kind"] == "codex")
    assert_message(session, "detail", "blocked", "server.board.session.blocked")
    assert session["label"] == "Config" and "label_key" not in session
    [route] = get(client, "/board/projects/context")["routes"]
    assert_message(route["from"], "label", "Any agent", "server.board.anyAgent")
    assert_message(route["to"], "label", "Capy thread", "server.display.capyThread")


def test_board_keys_only_conversation_titles_with_generated_provenance(make):
    core, client = make()
    core.projects.create(slug="context", name="Context")
    key = "server.inbox.title.webhookEvent"
    for handle, meta in {
        "h_generated": {"display_title_key": key, "display_title_args": {}},
        "h_authored": {},
        "h_invalid": {"display_title_key": key, "display_title_args": {"other": ["bad"]}},
    }.items():
        core.inbox.open_handle(handle=handle, owner="codex", destination="mailbox", ref="gemini", project="context",
                               title="Webhook event", meta=meta)
    rows = {item["handle"]: item for item in get(client, "/board/projects/context")["conversations"]}
    assert_message(rows["h_generated"], "title", "Webhook event", key)
    for handle in ("h_authored", "h_invalid"):
        assert rows[handle]["title"] == "Webhook event"
        assert "title_key" not in rows[handle] and "title_args" not in rows[handle]


def test_no_mcp_runtime_advertises_no_url(make):
    _, client = make(base_config(version=2, blocks={"mcp": {"enabled": False}}))
    runtime = get(client, "/board")["runtime"]
    assert runtime["mcp_url"] is None and not runtime["online"]
    assert re.fullmatch(r"\d+\.\d+\.\d+.*", runtime["version"])
