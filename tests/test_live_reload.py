# ruff: noqa: F811
from urllib.parse import urlparse

from conftest import OWNER, STATIC_KEY, call, payload
from test_discord import GUILD, USER, discord, ready  # noqa: F401


def approve(client, link):
    path = urlparse(link).path
    page = client.get(path, headers=OWNER)
    assert page.status_code == 200 and 'value="approve"' in page.text
    csrf = page.text.split('name="csrf" value="', 1)[1].split('"', 1)[0]
    assert client.post(path, data={"csrf": csrf, "token": "approve"}, headers=OWNER).status_code == 200


def test_discord_server_becomes_a_space_after_one_approval(discord):
    with discord(settings={"spaces": {}, "agents": {}}) as (core, client, block, _api):
        routine = core.blocks["claude-routine"]
        client.portal.call(block.dispatch, "READY", ready(guilds=[]))
        client.portal.call(block.dispatch, "GUILD_CREATE", {"id": GUILD, "name": "Home Lab", "owner_id": USER, "channels": []})
        out = payload(call(client, STATIC_KEY, "connect", {"what": "discord"}))
        step = out["next"][0]
        assert step["by"] == "person" and "Home Lab" in step["do"] and "switchboard.yaml" not in str(out)
        assert block.spaces == {}
        approve(client, step["link"])
        assert core.blocks["discord"] is block and core.blocks["claude-routine"] is routine
        [space] = block.spaces.values()
        assert space.label == "home-lab" and space.owner_ids == frozenset({USER}) and block.guild_spaces == {GUILD: "home-lab"}
        assert core.registrations.status(step["pending"]) == "approved"


def test_discord_owner_comes_from_a_direct_message(discord):
    with discord(settings={"spaces": {"home": {"guild_id": GUILD}}, "agents": {}}) as (core, client, block, _api):
        block.dm_users["4242"] = "zhehan"
        out = payload(call(client, STATIC_KEY, "connect", {"what": "discord"}))
        [step] = [s for s in out["next"] if s.get("link") and "owner" in s["do"]]
        approve(client, step["link"])
        assert block.owners(block.spaces["home"]) >= {"4242"}


def test_file_settings_win_over_saved_settings(discord):
    with discord(settings={"spaces": {"home": {"guild_id": GUILD, "owner_ids": [USER]}}, "agents": {}}) as (core, client, block, _api):
        core.save_block_settings("discord", {"spaces": {"home": {"owner_ids": ["999"]}, "extra": {"guild_id": "555555555555555555"}}})
        client.portal.call(core.reload_block, "discord")
        assert block.spaces["home"].owner_ids == frozenset({USER}) and "extra" in block.spaces
