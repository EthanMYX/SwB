from importlib.resources import files

import pytest
from test_companion_ade import connected, executable, wake
from test_companion_ade import isolated as isolated

from switchboard.companion.caps._ade_manifest import drivers, manifest
from switchboard.companion.caps.ade import AdeCapability
from switchboard.companion.caps.base import CapabilityError


def test_maestro_preset_loads(isolated):
    raw = files("switchboard.companion.caps").joinpath("ade_presets", "maestro.json").read_bytes()
    loaded, errors = drivers()
    assert "maestro.json" not in errors
    assert loaded["maestro"] == manifest(raw)


@pytest.mark.parametrize("queued", [False, True], ids=["immediate", "queued"])
async def test_maestro_lists_and_dispatches_to_exact_tab(isolated, monkeypatch, queued):
    root, _ = isolated
    monkeypatch.setenv("MAESTRO_USER_DATA", str(root))
    text = "--focus\n$(literal) café"
    executable(root, "maestro-cli", f'''
import json, os, sys

assert os.environ["MAESTRO_USER_DATA"] == {str(root)!r}
args = sys.argv[1:]
if args == ["status"]:
    print("Maestro is running on port 12345 with 2 agents")
    raise SystemExit(0)
if args == ["session", "list", "--json"]:
    result = {{"success": True, "sessions": [
        {{"tabId": tab, "sessionId": tab, "agentId": agent, "name": name, "state": state}}
        for tab, agent, name, state in [
            ("tab-target", "agent-review", "Review branch", "idle"),
            ("tab-busy", "agent-review", "Active turn", "busy"),
            ("tab-unknown", "agent-other", None, "unknown"),
            ("tab-invalid", "--invalid", "Invalid owner", "idle"),
        ]
    ]}}
elif args == ["dispatch", "agent-review", "--tab", "tab-target", "--queue", "--", {text!r}]:
    assert sys.stdin.read() == ""
    result = {{"success": True, "agentId": "agent-review", "sessionId": "tab-target",
               "tabId": "tab-target", "queued": {queued!r}}}
    if result["queued"]:
        result.update(queuePosition=1, itemId="queue-item")
else:
    raise SystemExit(2)
print(json.dumps(result))
''')
    async with connected(cap := AdeCapability()):
        found = await cap.invoke("list", {}, None)
        assert [(row["session"], row["name"], row["dir"], row["state"]) for row in found["sessions"]] == [
            ("tab-target", "Review branch", "", "idle"),
            ("tab-busy", "Active turn", "", "working"),
            ("tab-unknown", "", "", "unknown"),
        ]
        for tab in ("tab-busy", "tab-unknown", "tab-invalid"):
            with pytest.raises(CapabilityError, match="not ready"):
                await cap.invoke("prompt", wake("maestro", tab), None)
        assert await cap.invoke("prompt", wake("maestro", "tab-target", text), None) == {"delivered": True}
