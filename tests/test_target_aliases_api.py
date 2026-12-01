from conftest import CAPTAIN, OWNER, base_config, default_env


def setup(make, **targets):
    blocks = {"mcp": {}, "capy": {}, "grok-routine": {}}
    core, client = make(base_config(version=2, blocks=blocks, **({"targets": targets} if targets else {})), env=default_env())
    core.projects.create(slug="demo", name="Demo")
    csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
    return core, client, {**OWNER, "X-CSRF-Token": csrf}


def agents(client):
    return client.get("/api/agents", headers=OWNER).json()


def captain(client):
    if not any(c["id"] == CAPTAIN for c in agents(client)["captains"]):
        headers = {**OWNER, "X-CSRF-Token": client.get("/auth/session", headers=OWNER).json()["csrf"]}
        body = {"destination": "capy", "target": {"captain": CAPTAIN}, "project": "demo"}
        assert client.post("/api/routes", headers=headers, json=body).status_code == 200
    return next(c for c in agents(client)["captains"] if c["id"] == CAPTAIN)


def test_alias_round_trip(make):
    core, client, headers = setup(make)
    address = captain(client)["address"]
    response = client.post("/api/aliases", headers=headers, json={"alias": "boss", "target": address})
    assert response.status_code == 200
    assert response.json()["alias"] == "boss" and response.json()["target"] == address
    assert [r["alias"] for r in client.get("/api/aliases", headers=OWNER).json()["aliases"]] == ["boss"]
    assert captain(client)["aliases"] == ["boss"]
    assert core.slug_map(client.portal.call(core.targets))["boss"]["address"] == address
    assert client.delete("/api/aliases/boss", headers=headers).status_code == 200
    assert captain(client)["aliases"] == []
    assert "boss" not in core.slug_map(client.portal.call(core.targets))
    assert client.delete("/api/aliases/boss", headers=headers).status_code == 404


def test_alias_refusals(make):
    core, client, headers = setup(make, aliases={"chief": "agent:codex"})
    row = captain(client)
    address = row["address"]
    assert client.post("/api/aliases", headers=OWNER, json={"alias": "boss", "target": address}).status_code == 403
    assert client.post("/api/aliases", headers=headers, json={"alias": "boss", "target": address}).status_code == 200
    for alias in ("boss", "chief", *row["slugs"][:1]):
        response = client.post("/api/aliases", headers=headers, json={"alias": alias, "target": address})
        assert response.status_code == 409 and response.json() == {"error": "alias_taken"}
    assert client.post("/api/aliases", headers=headers, json={"alias": "Bad Alias", "target": address}).status_code == 400
    missing = client.post("/api/aliases", headers=headers, json={"alias": "other", "target": "capy:captain:nope"})
    assert missing.status_code == 400 and missing.json() == {"error": "target_not_found"}
    assert client.delete("/api/aliases/boss", headers=OWNER).status_code == 403


def test_grok_routine_remove_round_trip(make):
    core, client, headers = setup(make)
    grok = core.blocks["grok-routine"]
    client.portal.call(grok.save_routine, "grok-context", "demo", "key", None)

    def routines():
        return {r["name"]: r for r in agents(client)["routines"]}

    assert routines()["grok-context"]["address"] == "grok-routine:routine:grok-context"
    path = "/api/grok-routines/grok-context/remove?block=grok-routine"
    assert client.post(path, headers=OWNER).status_code == 403
    response = client.post(path, headers=headers)
    assert response.status_code == 200 and response.json() == {"name": "grok-context", "removed": True}
    assert "grok-context" not in routines()
    assert client.post(path, headers=headers).status_code == 404
