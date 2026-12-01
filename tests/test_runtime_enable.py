from conftest import STATIC_KEY, base_config, call, new_core, payload
from test_connect import connect
from test_e2e_dots_transcript import approve


def test_owner_turns_on_discord_with_one_approval(make, tmp_path, capy):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    first = connect(client, "discord")
    step = first["next"][0]
    assert step["by"] == "person" and step["link"] and "restart" not in str(first).lower()
    assert "discord" not in core.blocks
    approve(client, step["link"])
    assert "discord" in core.blocks
    second = connect(client, "discord")
    assert "/claims/discord/" in second["next"][0]["link"]
    status = call(client, STATIC_KEY, "discord_status")
    assert not status.get("isError") and "setup" in payload(status)


def test_owner_turns_on_conductor_with_one_approval(make):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    out = connect(client, "conductor")
    [step] = [s for s in out["next"] if s.get("pending")]
    approve(client, step["link"])
    assert "conductor" in core.blocks
    again = connect(client, "conductor")
    assert not any(s.get("pending") for s in again["next"])


def test_a_turned_on_block_loads_at_the_next_start(make, tmp_path, capy):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    approve(client, connect(client, "telegram")["next"][0]["link"])
    assert "telegram" in core.blocks
    again = new_core(tmp_path, capy, None, base_config(version=2, blocks={"mcp": {}}), None, None)
    assert "telegram" in again.blocks
