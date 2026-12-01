import httpx
from conftest import CAPTAIN, OWNER, STATIC_KEY, base_config, call, default_env, payload
from test_project_routines import TOKEN

FIRE = "https://api.anthropic.com/v1/claude_code/routines/{}/fire"


def setup(make):
    core, client = make(base_config(version=2, blocks={"mcp": {}, "capy": {}, "claude-routine": {}}), env=default_env())
    core.projects.create(slug="demo", name="Demo")
    csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
    return core, client, {**OWNER, "X-CSRF-Token": csrf}


def add(client, rid, name):
    args = {"fire_url": FIRE.format(rid), "token": TOKEN, "project": "demo", "name": name}
    assert payload(call(client, STATIC_KEY, "routine_add", args))["name"] == name


def agents(client):
    return client.get("/api/agents", headers=OWNER).json()


def routine(client, name):
    return next((r for r in agents(client)["routines"] if r["name"] == name), None)


def test_visibility_round_trip(make):
    core, client, headers = setup(make)
    add(client, "trig_ONE", "claude-one")
    assert routine(client, "claude-one")["visibility"] != "shared"
    response = client.post("/api/visibility", headers=headers, json={"resource": "target:claude-one", "visibility": "shared"})
    assert response.status_code == 200
    assert routine(client, "claude-one")["visibility"] == "shared"


def test_routine_primary_round_trip(make):
    core, client, headers = setup(make)
    add(client, "trig_ONE", "claude-one")
    add(client, "trig_TWO", "claude-two")
    assert routine(client, "claude-one")["primary"] and not routine(client, "claude-two")["primary"]
    response = client.post("/api/routines/claude-two/primary", headers=headers)
    assert response.status_code == 200 and response.json() == {"name": "claude-two", "primary": True}
    assert routine(client, "claude-two")["primary"] and not routine(client, "claude-one")["primary"]
    assert client.post("/api/routines/nope/primary", headers=headers).json() == {"error": "routine_not_found"}
    assert client.post("/api/routines/claude-two/primary", headers=OWNER).status_code == 403


def test_routine_remove_round_trip(make):
    core, client, headers = setup(make)
    add(client, "trig_ONE", "claude-one")
    assert client.post("/api/routines/claude-one/remove", headers=headers).status_code == 200
    assert routine(client, "claude-one") is None


def test_key_revoke_round_trip(make):
    core, client, headers = setup(make)
    key = core.connections.redeem(core.connections.mint(agent="claude-code", project="demo", client="Laptop", by="owner")["code"])
    assert key["key_id"] in {k["id"] for k in agents(client)["keys"]}
    assert client.post(f"/api/pairing/keys/{key['key_id']}/revoke", headers=headers).status_code == 200
    assert key["key_id"] not in {k["id"] for k in agents(client)["keys"]}


def test_change_access_flow(make):
    core, client, headers = setup(make)
    core.projects.create(slug="other", name="Other")
    old = core.connections.redeem(core.connections.mint(agent="codex", project="demo", client="Laptop", by="owner")["code"])
    body = {"agent": "codex", "project": "other", "client": "Laptop"}
    assert client.post("/api/pairing/codes", headers=OWNER, json=body).status_code == 403
    response = client.post("/api/pairing/codes", headers=headers, json=body)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    minted = response.json()
    assert minted["agent"] == "codex" and minted["project"] == "other" and minted["expires_in_s"] > 0
    new = core.connections.redeem(minted["code"])
    assert client.post(f"/api/pairing/keys/{old['key_id']}/revoke", headers=headers).status_code == 200
    keys = [k for k in agents(client)["keys"] if k["agent"] == "codex"]
    assert [k["id"] for k in keys] == [new["key_id"]]
    assert keys[0]["project"] == "other"
    bad = client.post("/api/pairing/codes", headers=headers, json={"agent": "codex", "project": "nope", "client": None})
    assert bad.status_code == 400 and bad.json()["error"] == "code_not_created"


def test_captain_route_set_and_remove_round_trip(make):
    core, client, headers = setup(make)
    body = {"destination": "capy", "target": {"captain": CAPTAIN}, "project": "demo"}
    response = client.post("/api/routes", headers=headers, json=body)
    assert response.status_code == 200
    rid = response.json()["id"]
    found = [c for c in agents(client)["captains"] if c["id"] == CAPTAIN]
    assert found and "demo" in found[0]["projects"]
    assert client.delete(f"/api/routes/{rid}", headers=headers).status_code == 200
    found = [c for c in agents(client)["captains"] if c["id"] == CAPTAIN]
    assert not found or "demo" not in found[0]["projects"]


def test_memory_scope_remove_round_trip(make):
    core, client, headers = setup(make)
    key = core.connections.redeem(core.connections.mint(agent="alpha", project="demo", client=None, by="owner")["code"])

    def scopes():
        return {r["id"]: r for r in client.get("/api/tokens", headers=OWNER).json()["stored"]}[key["key_id"]]["memory_scopes"]

    assert "project:demo" in scopes()
    response = client.post(f"/api/pairing/keys/{key['key_id']}/memory/remove", headers=headers, json={"scope": "project:demo"})
    assert response.status_code == 200 and response.json()["removed"] is True
    assert "project:demo" not in scopes()


def test_agent_rename_round_trip(make):
    core, client, headers = setup(make)
    core.connections.redeem(core.connections.mint(agent="alpha", project="demo", client=None, by="owner")["code"])
    assert client.post("/api/agents/alpha/rename", headers=OWNER, json={"name": "beta"}).status_code == 403
    response = client.post("/api/agents/alpha/rename", headers=headers, json={"name": "beta"})
    assert response.status_code == 200 and response.json()["new"] == "beta"
    assert {k["agent"] for k in agents(client)["keys"]} == {"beta"}
    response = client.post("/api/agents/beta/rename", headers=headers, json={"name": "owner"})
    assert response.status_code == 400 and response.json()["error"] == "agent_not_renamed"


def test_agent_detail_routes_round_trip(make):
    core, client, headers = setup(make)
    core.connections.redeem(core.connections.mint(agent="codex", project="demo", client=None, by="owner")["code"])
    detail = lambda: client.get("/api/agents/detail?kind=mailbox&id=codex", headers=OWNER).json()
    assert detail()["routes"] == []
    body = {"destination": "agent", "agent": "codex", "project": "demo", "target": {"agent": "claude"}}
    response = client.post("/api/routes", headers=headers, json=body)
    assert response.status_code == 200
    rid = response.json()["id"]
    assert [r["id"] for r in detail()["routes"]] == [rid]
    assert client.get("/api/agents/codex", headers=OWNER).json()["routes"][0]["agent"] == "codex"
    assert client.delete(f"/api/routes/{rid}", headers=headers).status_code == 200
    assert detail()["routes"] == []
