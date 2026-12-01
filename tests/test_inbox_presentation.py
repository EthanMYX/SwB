import json
from urllib.parse import urlsplit

import pytest

from conftest import STATIC_KEY, base_config, call, default_env, payload
from switchboard.blocks.webhook import _secret_names
from test_api_read import get
from test_github import PATH, SECRET, github_config, shared, signed


@pytest.mark.parametrize(("destination", "ref", "title", "key", "args"), [
    ("claude-routine", "wake", "Wake: claude-routine", "server.inbox.title.wake", {"agent": "claude-routine"}),
    ("slack", "studio", "Slack message", "server.inbox.title.platformMessage", {"platform": "Slack"}),
    ("mailbox", "codex", "Handoff from Codex", "server.inbox.title.handoffFrom", {"sender": "Codex"}),
    ("capy", "jam_SAMPLE", "Message", "inbox.message", {}),
])
def test_inbox_api_structures_generated_titles(make, destination, ref, title, key, args):
    core, client = make()
    handle = core.inbox.open_handle(owner="claude", destination=destination, ref=ref, project=None, title=None, meta={})
    [summary] = get(client, "/inbox")["conversations"]
    detail = get(client, f"/conversations/{handle}")["conversation"]
    for row in (summary, detail):
        assert (row["title"], row["title_key"], row["title_args"]) == (title, key, args)


def test_inbox_api_preserves_an_authored_title_that_matches_a_fallback(make):
    core, client = make()
    handle = core.inbox.open_handle(owner="claude", destination="claude-routine", ref="wake", project=None,
                                    title="Wake: claude-routine", meta={})
    row = get(client, f"/conversations/{handle}")["conversation"]
    assert row["title"] == "Wake: claude-routine"
    assert "title_key" not in row and "title_args" not in row


def test_inbox_api_structures_owner_update_title(make):
    core, client = make()
    core.owner_delivery.record_activity(core.auth.verify_bearer(STATIC_KEY))
    core.updates._prompt("1.0.8", "manual")
    [row] = get(client, "/inbox")["conversations"]
    assert (row["title"], row["title_key"], row["title_args"]) == (
        "Update SwB to 1.0.8", "server.inbox.title.update", {"product": "SwB", "version": "1.0.8"},
    )


def test_github_records_title_metadata_only_for_generated_event_titles(make):
    config = base_config(version=2, blocks={"mcp": {}, "github": github_config("triage")}, **shared())
    _, client = make(config, env={**default_env(), "GITHUB_WEBHOOK_SECRET": SECRET})
    for number, authored in ((18, None), (19, "An authored pull request title")):
        body = json.dumps({"repository": {"full_name": "acme/app"}, "action": "opened",
                           "sender": {"id": 42, "type": "User"}, "pull_request": {"number": number, "title": authored}}).encode()
        assert client.post(PATH, content=body, headers=signed(body, "pull_request", f"fixture-{number}")).status_code == 200

    rows = {row["title"]: row for row in get(client, "/inbox")["conversations"]}
    generated = rows["Pull request opened #18"]
    assert (generated["title_key"], generated["title_args"]) == (
        "server.inbox.title.github.pullRequest", {"detail": " opened #18"},
    )
    assert "title_key" not in rows["An authored pull request title"]


def test_webhook_records_a_structured_default_event_title(make):
    config = base_config(visibility={"defaults": {"channel": "shared", "target": "shared"}})
    core, client = make(config)
    hook = payload(call(client, STATIC_KEY, "webhook_create", {"name": "alerts", "verify": "path", "to": "agent:claude"}))
    name, _, _ = _secret_names(hook["id"])
    key = "fixture-inbound-path-secret"
    core.claims.save_secret(name, key)
    path = urlsplit(hook["url"]).path.replace("<secret>", key)
    assert client.post(path, json={"fixture": "value"}).status_code == 200
    [row] = get(client, "/inbox")["conversations"]
    assert (row["title"], row["title_key"], row["title_args"]) == ("Webhook event", "server.inbox.title.webhookEvent", {})
