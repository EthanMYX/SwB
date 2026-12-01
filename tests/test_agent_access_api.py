"""Owner-set per-agent access limits: stored, applied live to every cfg.key_* reader, and kept across restarts."""

from conftest import OWNER, base_config, call, default_env, error_text, payload


def config():
    cfg = base_config(version=2, blocks={"mcp": {}, "capy": {}})
    cfg["auth"]["key_tools"] = {"second": ["send"]}
    return cfg


def setup(make):
    core, client = make(config(), env=default_env())
    core.projects.create(slug="demo", name="Demo")
    csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
    return core, client, {**OWNER, "X-CSRF-Token": csrf}


def pair(core, client, headers, agent="codex"):
    minted = client.post("/api/pairing/codes", headers=headers, json={"agent": agent, "project": "demo", "client": "Laptop"})
    assert minted.status_code == 200
    return core.connections.redeem(minted.json()["code"])


def put(client, headers, agent, body):
    return client.put(f"/api/agents/{agent}/access", headers=headers, json=body)


def key_row(client, agent):
    return next(k for k in client.get("/api/agents", headers=OWNER).json()["keys"] if k["agent"] == agent)


def test_tool_limit_round_trip(make):
    core, client, headers = setup(make)
    key = pair(core, client, headers)["key"]
    assert "switchboard_status" in client.get("/api/agents/codex/access", headers=OWNER).json()["tool_choices"]
    assert not call(client, key, "switchboard_status").get("isError")

    response = put(client, headers, "codex", {"tools": ["targets"]})
    assert response.status_code == 200
    assert response.json()["tools"] == ["targets"] and response.json()["source"]["tools"] == "stored"
    assert core.cfg.key_tools["codex"] == ("targets",)
    assert "may call only targets" in error_text(call(client, key, "switchboard_status"))
    assert "targets" in payload(call(client, key, "targets"))
    assert core.audit.recent(action="agent_access_set")[0]["target"] == "codex"

    assert put(client, headers, "codex", {"tools": None}).status_code == 200
    assert "codex" not in core.cfg.key_tools
    assert not call(client, key, "switchboard_status").get("isError")


def test_scope_limit_shows_in_get_and_agents(make):
    core, client, headers = setup(make)
    pair(core, client, headers)
    assert put(client, headers, "codex", {"scopes": ["project:demo"]}).status_code == 200
    got = client.get("/api/agents/codex/access", headers=OWNER).json()
    assert got["scopes"] == ["project:demo"] and got["tools"] is None
    assert got["source"] == {"scopes": "stored", "tools": None, "targets": None}
    assert key_row(client, "codex")["access"] == {"scopes": ["project:demo"], "tools": None, "targets": None}
    assert core.connections.key_scopes["codex"] == ("project:demo",)


def test_invalid_values_are_refused(make):
    _, client, headers = setup(make)
    for body in ({"scopes": ["project:nope"]}, {"scopes": ["root"]}, {"tools": ["Bad-Tool"]}, {"tools": [""]}, {"tools": []},
                 {"targets": [f"t{i}" for i in range(65)]}, {"targets": [" spaced"]}, {}, {"other": ["x"]}):
        assert put(client, headers, "codex", body).status_code == 400, body
    for agent in ("Codex", "slack", "owner"):
        assert put(client, headers, agent, {"tools": ["send"]}).json() == {"error": "invalid_agent"}


def test_config_limits_stay_read_only(make):
    core, client, headers = setup(make)
    response = put(client, headers, "second", {"tools": ["targets"]})
    assert response.status_code == 400 and response.json()["error"] == "access_from_config"
    assert put(client, headers, "second", {"tools": None}).json()["error"] == "access_from_config"
    assert core.cfg.key_tools["second"] == ("send",)
    assert put(client, headers, "second", {"targets": ["agent:claude"]}).status_code == 200
    got = client.get("/api/agents/second/access", headers=OWNER).json()
    assert got["source"] == {"scopes": None, "tools": "config", "targets": "stored"}


def test_writes_need_csrf(make):
    core, client, _ = setup(make)
    assert put(client, OWNER, "codex", {"tools": ["targets"]}).status_code == 403
    assert "codex" not in core.cfg.key_tools
    assert client.put("/api/agents/codex/access", json={"tools": ["targets"]}).status_code in (401, 403)


def test_limits_survive_a_restart(make):
    _, client, headers = setup(make)
    assert put(client, headers, "codex", {"scopes": ["project:demo"], "tools": ["targets", "send"]}).status_code == 200
    assert put(client, headers, "second", {"scopes": ["general"]}).status_code == 200
    core, client = make(config(), env=default_env())
    assert core.cfg.key_tools["codex"] == ("targets", "send") and core.cfg.key_scopes["codex"] == ("project:demo",)
    assert core.connections.key_scopes is core.cfg.key_scopes
    assert core.cfg.key_tools["second"] == ("send",) and core.cfg.key_scopes["second"] == ("general",)
    got = client.get("/api/agents/codex/access", headers=OWNER).json()
    assert got["tools"] == ["targets", "send"] and got["source"]["tools"] == "stored"
