import itertools

import httpx
import pytest
import yaml
from starlette.testclient import TestClient

from conftest import CAPTAIN, call, payload
from slackfix import BOT_USER, ENV, KEY_FIXED, KEY_FULL, OWNER_A, ROOT, TEAM_A, Clock, FakeWorld, Hooks, base_config
from switchboard.app import create_app
from switchboard.core import Switchboard
from test_listen import ingest, opened

CHANNEL = "CPUBLIC01"
APP = "ASWB00001"
ALLOWED = "UALLOWED01"
GUEST = "UGUEST0001"


@pytest.fixture
def slack_app(tmp_path, monkeypatch):
    world, hooks = FakeWorld(), Hooks()
    settings = base_config()
    ws = settings["workspaces"]["a2a"]
    ws.pop("sinks")
    ws.update(app_id=APP, command_senders=[ALLOWED])
    path = tmp_path / "config.yaml"
    path.write_text(yaml.safe_dump({"slack": settings, "visibility": {"defaults": {"target": "shared", "channel": "shared"}}}))
    env = {**ENV, "SWITCHBOARD_KEY_FULL": KEY_FULL, "SWITCHBOARD_KEY_FIXED": KEY_FIXED}
    core = Switchboard(path, tmp_path / "data", env=env, slack_options={
        "client_factory": world.factory, "http": httpx.AsyncClient(transport=httpx.MockTransport(hooks.handler)),
        "own_post_grace": 0, "connect": False,
    })
    pair = core.connections.mint(agent="paired", project=None, client=None, by="owner")
    paired = core.connections.redeem(pair["code"])["key"]
    with TestClient(create_app(core)) as client:
        client.portal.call(core.blocks["slack"].refresh)
        monkeypatch.setattr(core, "mailbox_offline", lambda _: False)
        requests = itertools.count()

        def command(text, *, user=OWNER_A, team=TEAM_A, app=APP, trigger=None, channel=CHANNEL):
            client.portal.call(core.slack.handle_socket, "a2a", "slash_commands", {
                "command": "/swb", "text": text, "team_id": team, "api_app_id": app, "channel_id": channel,
                "user_id": user, "trigger_id": str(next(requests)) if trigger is None else trigger,
                "response_url": "https://hooks.slack.com/commands/test",
            })

        def message(text, *, user=OWNER_A, thread=None, mention=True, channel=CHANNEL):
            ts = f"1700000500.{next(requests) + 1:06d}"
            out = client.portal.call(core.slack.ingest, "a2a", {
                "type": "app_mention" if mention else "message", "channel": channel, "user": user, "ts": ts,
                "text": f"<@{BOT_USER}> {text}" if mention else text, "thread_ts": thread,
            })
            return ts, out

        yield core, client, world, hooks, paired, command, message


def addressed(core, agent):
    return [item for item in core.inbox.read(owner=agent, since=0)["items"]
            if item.get("addressed_to_us") and item.get("target") == agent]


def test_slack_commands_and_one_off_relay_through_mcp(slack_app):
    core, client, world, hooks, paired, command, message = slack_app
    default = core.slack.targets["full"].name
    command("use full")
    command("who")
    assert hooks.bodies() == [
        {"response_type": "ephemeral", "replace_original": False, "text": f"{default} answers here now."},
        {"response_type": "ephemeral", "replace_original": False, "text": f"{default} answers here."},
    ]

    ts, selected = message("@paired Check *this*")
    assert selected["target"] == "paired"
    [item] = payload(call(client, paired, "wait", {"timeout_s": 0}))["items"]
    assert item["raw_text"] == "Check *this*" and item["from"]["trust"] == "owner"
    reply = payload(call(client, paired, "reply", {"conversation": item["handle"], "text": "*Done*"}))
    assert reply["posted_in"] == CHANNEL and reply["thread_ts"] == ts
    assert core.slack.store.sent_target(TEAM_A, CHANNEL, reply["ts"]) == "agent:paired"
    [post] = [kwargs for _, method, kwargs in world.calls if method == "chat_postMessage"]
    assert post["text"] == "*Done*" and post["thread_ts"] == ts
    assert post["username"] == core.slack.targets["paired"].name

    assert message("A new request")[1]["target"] == "full"
    assert message("A second request")[1]["target"] == "full"
    assert len({item["handle"] for item in addressed(core, "full") if "raw_text" in item}) == 1
    assert message("Follow up in the original thread", thread=ts, mention=False)[1]["target"] == "paired"
    assert addressed(core, "paired")[-1]["handle"] != item["handle"]
    command("who")
    assert hooks.bodies()[-1]["text"] == f"{default} answers here."
    command("agents")
    assert f"{default} answers now." in hooks.bodies()[-1]["text"]


def test_slack_reply_to_an_old_bot_root_takes_precedence_over_the_main(slack_app):
    core, client, _, _, _, command, message = slack_app
    sent = payload(call(client, KEY_FULL, "slack_post", {"workspace": "a2a", "channel": CHANNEL, "text": "Old answer"}))
    command("use fixed")
    assert message("Question about your old answer", thread=sent["ts"], mention=False)[1]["target"] == "full"
    assert message("@fixed A one-off", thread=sent["ts"])[1]["target"] == "fixed"
    command("who")
    assert core.blocks["slack"].routing.main("slack", "a2a", CHANNEL) == "agent:fixed"


def test_slack_socket_auth_and_allowed_senders(slack_app):
    core, _, world, hooks, _, command, message = slack_app
    command("use paired", team="TOTHER000", trigger="wrong-team")
    command("use paired", app="AOTHER000", trigger="wrong-app")
    command("use paired", user=GUEST, trigger="guest")
    assert message("@paired Do something", user=GUEST)[1] is None
    assert not hooks.bodies()
    assert not {"chat_postEphemeral", "chat_postMessage", "reactions_add"}.intersection(world.names())
    assert len(core.audit.recent(action="command_refused")) == 2
    assert not addressed(core, "paired")

    command("use paired", user=ALLOWED, trigger="allowed")
    command("who", user=ALLOWED, trigger="allowed")
    assert len(hooks.bodies()) == 1
    assert hooks.bodies()[0]["text"] == f"{core.slack.targets['paired'].name} answers here now."
    message("An allowed sender can relay", user=ALLOWED)
    [item] = addressed(core, "paired")
    assert item["from"]["trust"] == "external" and "raw_text" not in item


def test_slack_slash_passthrough_and_offline_notice(slack_app, monkeypatch):
    core, client, world, _, paired, command, message = slack_app
    monkeypatch.setattr(core, "mailbox_offline", lambda agent: agent == "paired")
    command("use paired")
    command("send /paths   --raw  ")
    message("/agent-command   *value*  ")
    assert [item["raw_text"] for item in addressed(core, "paired")] == ["/paths   --raw  ", "/agent-command   *value*  "]
    assert world.names().count("chat_postEphemeral") == 1
    latest = addressed(core, "paired")[-1]
    payload(call(client, paired, "reply", {"conversation": latest["handle"], "text": "Answer"}))
    message("Back?")
    assert world.names().count("chat_postEphemeral") == 2


def test_slack_no_route_notice_is_rate_limited(slack_app):
    core, _, world, _, _, _, message = slack_app
    for text in ("First question", "Second question"):
        assert message(text)[1]["target"] is None
    [notice] = [kwargs["text"] for _, method, kwargs in world.calls if method == "chat_postEphemeral"]
    assert notice == "Send /swb use and an agent name to choose who answers here."
    assert core.blocks["slack"].status()["drop_reasons"] == {"work needs a target": 2}


def test_slack_retries_a_failed_block_send_once_after_recovery(tmp_path, monkeypatch):
    from test_slack_replies import build, mention

    core, world, routine = build(tmp_path)
    clock = Clock()
    monkeypatch.setattr(core.store, "clock", clock)
    original_send = core.send
    attempts = []

    async def send(*args, **kwargs):
        attempts.append(kwargs)
        if len(attempts) <= 2:
            raise RuntimeError("fake offline delivery")
        return await original_send(*args, **kwargs)

    monkeypatch.setattr(core, "send", send)
    with TestClient(create_app(core)) as client:
        intake = core.blocks["slack"]
        client.portal.call(intake.refresh)
        first = mention("claude First request")
        second = mention("claude Second request", ts="1700000500.000002")
        client.portal.call(core.slack.ingest, "a2a", first)
        client.portal.call(core.slack.ingest, "a2a", second)
        assert not routine
        assert world.names().count("chat_postEphemeral") == 1
        assert len(core.store.q("SELECT * FROM chat_pending")) == 2
        clock.t += 60
        client.portal.call(intake._retry_pending)
        client.portal.call(intake._retry_pending)
        assert len(attempts) == 4 and len(routine) == 2
        assert not core.store.q("SELECT * FROM chat_pending")


def test_slack_uses_locked_global_route_instead_of_an_explicit_send(opened, capy):
    with opened(channels=[], mapped=None, workspace_project=None, capy=capy) as (core, client, _, fires):
        core.routes.set(destination="capy", agent=None, project=None, target={"captain": CAPTAIN},
                        defaults={"delivery": "steer"}, allow_override=False, note="", by="owner")
        ingest(core, client, type="app_mention", text=f"<@{BOT_USER}> Can you check this?", user=OWNER_A)
        [sent] = [body for method, path, body in capy.requests if method == "POST" and path == f"/api/v1/threads/{CAPTAIN}/message"]
        assert sent["delivery"] == "steer" and "Can you check this?" in sent["text"]
        [handle] = core.inbox.handles(owner="slack", destination="capy")
        assert handle["meta"]["route"] == "global" and not fires


def test_slack_bot_manifest_registers_swb_for_socket_mode():
    files = ROOT / "manifests"
    app = yaml.safe_load((files / "workspace-a-agent.yaml").read_text())
    assert app["settings"]["socket_mode_enabled"]
    assert "commands" in app["oauth_config"]["scopes"]["bot"]
    [command] = app["features"]["slash_commands"]
    assert command["command"] == "/swb" and "url" not in command
    user_app = yaml.safe_load((files / "workspace-b-user-only.yaml").read_text())
    assert "slash_commands" not in user_app.get("features", {})
