from conftest import STATIC_KEY, base_config, call, payload
from test_connect import approve, connect

import switchboard.blocks.slack.credentials as slack_credentials

TOKEN = "xoxb-" + "1" * 12 + "-" + "2" * 12 + "-" + "a" * 24


async def identity(token):
    return {"ok": True, "team_id": "T0EXAMPLE1", "team": "Example Team", "user_id": "U0BOT"} if token == TOKEN else None


def test_slack_turns_on_from_its_bot_token(make, monkeypatch):
    monkeypatch.setattr(slack_credentials, "slack_identity", identity)
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    first = connect(client, "slack")
    step = first["next"][0]
    assert step["link"] and step["create_app"].startswith("https://api.slack.com/apps?new_app=1")
    assert "slack" not in core.blocks
    approve(client, step["link"], TOKEN)
    block = core.blocks["slack"]
    assert block.token_names == {"example-team": ["SLACK_EXAMPLE_TEAM_BOT_TOKEN", "SLACK_EXAMPLE_TEAM_APP_TOKEN"]}
    assert core.secret("SLACK_EXAMPLE_TEAM_BOT_TOKEN") == TOKEN
    assert not core.store.q("SELECT 1 FROM secrets WHERE name LIKE 'SWB_REGISTER_%'")
    again = connect(client, "slack")
    assert "SLACK_EXAMPLE_TEAM_APP_TOKEN" in str(again["next"][0]) and "restart" not in str(again).lower()
    assert not payload(call(client, STATIC_KEY, "slack_workspaces")).get("isError")


def test_slack_turns_on_for_the_owner_account_only(make, monkeypatch):
    user_token = "xoxp-" + "1" * 12 + "-" + "2" * 12 + "-" + "c" * 24

    async def user_identity(token):
        return {"ok": True, "team_id": "T0EXAMPLE2", "team": "Solo"} if token == user_token else None

    monkeypatch.setattr(slack_credentials, "slack_identity", user_identity)
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    link = connect(client, "slack", choose={"identity": "user"})["next"][0]["link"]
    approve(client, link, user_token)
    assert core.blocks["slack"].token_kinds == {"solo": {"user": "SLACK_SOLO_USER_TOKEN", "app": "SLACK_SOLO_APP_TOKEN"}}


def test_slack_refuses_a_token_slack_does_not_confirm(make, monkeypatch):
    monkeypatch.setattr(slack_credentials, "slack_identity", identity)
    core, client = make(config=base_config(version=2, blocks={"mcp": {}}))
    link = connect(client, "slack")["next"][0]["link"]
    approve(client, link, "xoxb-" + "9" * 12 + "-" + "9" * 12 + "-" + "b" * 24, status=400)
    assert "slack" not in core.blocks
