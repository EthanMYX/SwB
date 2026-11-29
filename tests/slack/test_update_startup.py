import asyncio
import json

import httpx
import pytest
import yaml

from conftest import CAPTAIN, CAPTAIN2, Clock, default_env, eventually
from slackfix import ENV, FakeWorld, Hooks, base_config
from switchboard.app import create_app
from switchboard.blocks.dots import DotsBlock
from switchboard.blocks.slack.intake import SlackIntake
from switchboard.core import Switchboard
from switchboard.slack.engine import SlackEngine
from switchboard.slack.slack import WorkspaceRuntime


@pytest.mark.parametrize("promote", [False, True])
async def test_candidate_defers_connector_effects_without_blocking_startup(tmp_path, capy, monkeypatch, promote):
    clock, world, hooks = Clock(), FakeWorld(), Hooks()
    slack = base_config()
    slack["workspaces"]["private"]["intake"] = "poll"
    path = tmp_path / "config.yaml"
    path.write_text(yaml.safe_dump({
        "slack": slack,
        "destinations": {"capy": {"default_route": {"captain": CAPTAIN}},
                         "dots": {"workspace": "a2a", "poll_seconds": 0}},
    }))
    version = "1.0.1"
    core = Switchboard(path, tmp_path / "data",
                       env={**ENV, **default_env(), "SWB_UPDATE_CANDIDATE": version},
                       clock=clock, slack_options={"client_factory": world.factory,
                                                   "http": httpx.AsyncClient(transport=httpx.MockTransport(hooks.handler))},
                       destination_options={"capy": {"transport": httpx.MockTransport(capy.handler)}})
    core.updates.installed = version
    active = core.inbox.open_handle(owner="claude", destination="capy", ref=CAPTAIN, project=None, title=None,
                                    meta={}, status="following")
    clock.t -= 8 * 86400
    expired = core.inbox.open_handle(owner="claude", destination="capy", ref=CAPTAIN2, project=None, title=None,
                                     meta={}, status="following")
    clock.t += 8 * 86400

    effects = set()

    def record(name, *, block=False):
        async def run(*args):
            effects.add(name)
            if block:
                await asyncio.Future()
        return run

    monkeypatch.setattr(WorkspaceRuntime, "_run_socket", record("slack socket", block=True))
    monkeypatch.setattr(WorkspaceRuntime, "_poll_loop", record("slack poll", block=True))
    monkeypatch.setattr(SlackEngine, "_maintenance", record("slack maintenance", block=True))
    monkeypatch.setattr(SlackIntake, "refresh", record("slack targets"))
    monkeypatch.setattr(SlackIntake, "relay", record("slack relay"))
    monkeypatch.setattr(DotsBlock, "poll_dms", record("dots poll", block=True))
    relay = core.inbox.open_handle(owner="slack", destination="mailbox", ref="claude", project=None, title=None, meta={})
    await core.inbox.add(relay, "final", {"text": "pending relay"})

    app = create_app(core).starlette
    async with asyncio.timeout(3), app.router.lifespan_context(app):
        runtime = core.slack.runtimes["a2a"]
        sinks = core.slack.sinks["a2a"]
        assert runtime.bot_user_id
        assert world.names().count("auth_test") == 3
        assert not runtime.tasks and all(sink._task is None for sink in sinks)
        await core.blocks["slack"].changed()
        await asyncio.sleep(0)
        assert not effects and not capy.requests and not capy.connects
        assert core.inbox.handle(expired)["open"] and core.inbox.handle(active)["open"]
        assert core.routes.resolve(destination="capy", agent="", project=None)[0] is None
        startup = [*core.slack._tasks, core.blocks["capy"]._resume_task, core.blocks["dots"]._poll,
                   core.blocks["dots"]._task]
        assert all(not task.done() for task in startup)

        if promote:
            core.updates.path.mkdir()
            core.updates.result.write_text(json.dumps({"version": version, "outcome": "applied"}))
            await eventually(lambda: {"slack socket", "slack poll", "slack maintenance", "slack targets",
                                       "slack relay", "dots poll"} <= effects)
            await eventually(lambda: bool(capy.streams(CAPTAIN)))
            assert not capy.streams(CAPTAIN2)
            assert core.inbox.handle(expired)["status"] == "expired"
            route, _ = core.routes.resolve(destination="capy", agent="", project=None)
            assert route.target == {"captain": CAPTAIN}
            assert all(sink._task is not None for sink in sinks)

    assert all(task.done() for task in startup)
    if not promote:
        assert not effects and not capy.requests and not capy.connects
