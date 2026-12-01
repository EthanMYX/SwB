import asyncio

from conftest import CAPTAIN, CAPTAIN2, OWNER, base_config, default_env

TOKEN = "sk-ant-oat01-" + "t" * 20
DISCOVERED = [f"jam_DISCOVERED{i}000000000000000" for i in range(3)]
ROUTINES = {
    "claude": {},
    "claude-context": {"routine_id": "trig_01CONTEXT", "token_env": "CONTEXT_TOKEN", "name": "Penn Course MCPs"},
    "claude-hci": {"routine_id": "trig_01HCI", "token_env": "HCI_TOKEN", "name": "HCI Research"},
    "claude-ohp": {"routine_id": "trig_01OHP", "token_env": "OHP_TOKEN", "name": "ohp"},
    "claude-poki": {"routine_id": "trig_01POKI", "token_env": "POKI_TOKEN", "name": "Poki Agent"},
    "claude-web": {"routine_id": "trig_01WEB", "token_env": "WEB_TOKEN"},
}


def console(make, capy, routed):
    capy.captains += [{"id": jam, "code": f"DISC-{i}", "name": f"Discovered {i}", "title": f"Discovered {i}"}
                      for i, jam in enumerate(DISCOVERED)]
    config = base_config(version=2, blocks={"mcp": {}, "capy": {}, "claude-routine": {"use": "claude-routine", "routines": ROUTINES}})
    env = {**default_env(), **{f"{name.split('-')[1].upper()}_TOKEN": TOKEN for name in ROUTINES if "-" in name}}
    core, client = make(config, env=env)
    for route in core.routes.list("capy"):
        core.routes.remove(route.id, by="owner")
    for captain in routed:
        core.routes.set(destination="capy", agent=None, project=None, target={"captain": captain},
                        defaults=None, allow_override=False, note="", by="owner")
    return core, client


def captains(client):
    targets = client.get("/api/targets", headers=OWNER).json()["targets"]
    chat = client.get("/api/chat-routing", headers=OWNER).json()["targets"]
    agents = client.get("/api/agents", headers=OWNER).json()["captains"]
    return ({t["id"] for t in targets if t["kind"] == "captain"}, {t["id"] for t in chat if t["kind"] == "captain"},
            {row["id"] for row in agents})


def test_discovered_captains_stay_out_of_console_pickers_until_routed(make, capy):
    core, client = console(make, capy, routed=[])
    discovered = {t["id"] for t in asyncio.run(core.targets(kind="captain"))}
    assert discovered == {CAPTAIN, CAPTAIN2, *DISCOVERED}
    assert captains(client) == (set(), set(), set())


def test_a_routed_captain_is_the_only_captain_in_console_pickers(make, capy):
    core, client = console(make, capy, routed=[CAPTAIN2])
    assert captains(client) == ({CAPTAIN2}, {CAPTAIN2}, {CAPTAIN2})


def test_console_routines_are_the_set_up_ones_with_their_claude_project(make, capy):
    core, client = console(make, capy, routed=[])
    rows = {t["id"]: t for t in client.get("/api/targets", headers=OWNER).json()["targets"] if t["kind"] == "routine"}
    assert set(rows) == set(ROUTINES) - {"claude"}
    assert {name: row["claude_project"] for name, row in rows.items()} == {
        "claude-context": "Penn Course MCPs", "claude-hci": "HCI Research", "claude-ohp": "ohp", "claude-poki": "Poki Agent",
        "claude-web": None,
    }
    assert {row["agent"] for row in rows.values()} == {"claude"}
    agents = {row["name"] for row in client.get("/api/agents", headers=OWNER).json()["routines"]}
    assert agents == set(rows)


def test_agent_mailboxes_need_a_credential(make, capy):
    core, client = console(make, capy, routed=[])
    core.routes.set(destination="agent", agent="ghost", project=None, target={"agent": "claude"},
                    defaults=None, allow_override=False, note="", by="owner")
    assert "ghost" in core.known_agents()
    pairing = core.connections.mint(agent="codex", project=None, client=None, by="owner")
    core.connections.redeem(pairing["code"])
    agents = {t["id"] for t in client.get("/api/targets", headers=OWNER).json()["targets"] if t["kind"] == "agent"}
    assert "codex" in agents and "ghost" not in agents
