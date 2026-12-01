from importlib.resources import files

import pytest
from test_companion_ade import connected, executable, wake
from test_companion_ade import isolated as isolated

from switchboard.companion.caps._ade_manifest import drivers, manifest
from switchboard.companion.caps.ade import AdeCapability, _probe
from switchboard.companion.caps.base import CapabilityError


def test_paradev_preset_loads(isolated):
    raw = files("switchboard.companion.caps").joinpath("ade_presets", "paradev.json").read_bytes()
    loaded, errors = drivers()
    assert "paradev.json" not in errors
    assert loaded["paradev"] == manifest(raw)


def test_paradev_preset_requires_a_workspace(isolated, monkeypatch):
    root, _ = isolated
    monkeypatch.delenv("SUPERSET_WORKSPACE_ID", raising=False)
    executable(root, "paradev", "raise SystemExit(2)")
    loaded, _ = drivers()
    assert _probe(loaded["paradev"]) == "Run the companion in a Paradev workspace terminal."


@pytest.mark.parametrize("ack", ["sent", "queued", "wrong_session"])
async def test_paradev_preset_lists_and_delivers_only_to_idle_chats(isolated, monkeypatch, ack):
    root, _ = isolated
    workspace = "62be6989-2133-4a6b-a59c-614f5b3f541f"
    monkeypatch.setenv("SUPERSET_WORKSPACE_ID", workspace)
    monkeypatch.setenv("SUPERSET_ORGANIZATION_ID", "org_workspace")
    text = '--wait\n"$(do not expand)" café'
    executable(root, "paradev", f'''
import json, os, sys

assert os.environ["SUPERSET_WORKSPACE_ID"] == {workspace!r}
assert os.environ["SUPERSET_ORGANIZATION_ID"] == "org_workspace"
args = sys.argv[1:]
if args == ["--version"]:
    print("2.0.13")
    raise SystemExit(0)
if args == ["sessions", "list", "--workspace", {workspace!r}, "--local", "--limit", "16", "--json"]:
    result = [
        {{"sessionId": ident, "scopeId": {workspace!r}, "title": title, "harness": "claude",
          "status": status, "live": live, "terminalId": None}}
        for ident, title, status, live in [
            ("chat_idle", "Example", "idle", True),
            ("chat_running", None, "running", True),
            ("chat_starting", None, "starting", True),
            ("chat_blocked", None, "awaiting_input", True),
            ("chat_stopped", None, "idle", False),
            ("chat_not_loaded", None, "not_loaded", True),
            ("chat_offline", None, "offline", True),
            ("chat_dead", None, "dead", True),
        ]
    ]
elif args == ["sessions", "send", "--workspace", {workspace!r}, "--session", "chat_idle",
              "--local", "--prompt=" + {text!r}, "--json"]:
    result = {{"sessionId": {"chat_successor" if ack == "wrong_session" else "chat_idle"!r},
               "itemId": "item_wake", "queued": {ack == "queued"!r}}}
else:
    raise SystemExit(2)
print(json.dumps(result))
''')

    async with connected(cap := AdeCapability()):
        listed = await cap.invoke("list", {}, None)
        assert [(row["session"], row["name"], row["dir"], row["state"]) for row in listed["sessions"]] == [
            ("chat_idle", "Example", "", "idle"),
            ("chat_running", "", "", "working"),
            ("chat_starting", "", "", "working"),
            ("chat_blocked", "", "", "blocked"),
        ]
        for ident in ("chat_running", "chat_starting", "chat_blocked", "chat_stopped",
                      "chat_not_loaded", "chat_offline", "chat_dead"):
            with pytest.raises(CapabilityError, match="not ready"):
                await cap.invoke("prompt", wake("paradev", ident), None)
        prompt = wake("paradev", "chat_idle", text)
        if ack != "wrong_session":
            assert await cap.invoke("prompt", prompt, None) == {"delivered": True}
        else:
            with pytest.raises(CapabilityError, match="could not complete"):
                await cap.invoke("prompt", prompt, None)
