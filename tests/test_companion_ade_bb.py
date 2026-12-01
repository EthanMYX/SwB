from importlib.resources import files

import pytest
from test_companion_ade import connected, executable, wake
from test_companion_ade import isolated as isolated

from switchboard.companion.caps._ade_manifest import drivers, manifest
from switchboard.companion.caps.ade import AdeCapability
from switchboard.companion.caps.base import CapabilityError


def test_bb_preset_loads(isolated):
    raw = files("switchboard.companion.caps").joinpath("ade_presets", "bb.json").read_bytes()
    loaded, errors = drivers()
    assert "bb.json" not in errors
    assert loaded["bb"] == manifest(raw)


def test_bb_preset_requires_a_caller_thread(isolated, monkeypatch):
    root, _ = isolated
    monkeypatch.delenv("BB_TERMINAL_SESSION_ID", raising=False)
    executable(root, "bb", "raise SystemExit(0)")
    assert AdeCapability().available() == "Run the companion in a bb thread."


@pytest.mark.parametrize("delivery", ["sent", "queued"])
async def test_bb_preset_lists_threads_and_sends_a_queued_mode_prompt(isolated, monkeypatch, delivery):
    root, _ = isolated
    monkeypatch.setenv("BB_TERMINAL_SESSION_ID", "thr_caller")
    monkeypatch.setenv("BB_SERVER_URL", "http://127.0.0.1:49161")
    text = "--literal argument\n$(do not expand) café"
    executable(root, "bb", f'''
import json, os, sys

assert os.environ["BB_TERMINAL_SESSION_ID"] == "thr_caller"
assert os.environ["BB_SERVER_URL"] == "http://127.0.0.1:49161"
args = sys.argv[1:]
if args == ["status", "--json"]:
    result = {{"thread": {{"id": "thr_caller", "status": "active"}}}}
elif args == ["thread", "list", "--json"]:
    result = [
        {{"id": ident, "status": status, "title": title, "environmentPath": path}}
        for ident, status, title, path in [
            ("thr_target", "idle", "Workspace thread", "/work/demo"),
            ("thr_active", "active", None, None),
            ("thr_starting", "starting", None, None),
            ("thr_stopping", "stopping", None, None),
            ("thr_error", "error", None, None),
            ("thr_pending", "pending", None, None),
            ("thr_caller", "active", None, None),
        ]
    ]
elif args == ["thread", "tell", "thr_target", "--mode", "queue", "--message-file", "-", "--json"]:
    assert sys.stdin.buffer.read().decode("utf-8") == {text!r}
    result = {{"threadId": "thr_target", "ok": True, "mode": "queue", "delivery": {delivery!r}}}
    if result["delivery"] == "sent":
        result["messageSequence"] = 42
    else:
        result["queuedMessage"] = {{"id": "qm_1", "waitingOn": {{"kind": "thread-busy"}}}}
else:
    raise SystemExit(2)
print(json.dumps(result))
''')
    async with connected(cap := AdeCapability()):
        listed = await cap.invoke("list", {}, None)
        assert [(row["session"], row["name"], row["dir"], row["state"]) for row in listed["sessions"]] == [
            ("thr_target", "Workspace thread", "demo", "idle"),
            ("thr_active", "", "", "working"),
            ("thr_starting", "", "", "working"),
            ("thr_stopping", "", "", "working"),
            ("thr_error", "", "", "blocked"),
        ]
        for ident in ("thr_active", "thr_error", "thr_pending", "thr_caller"):
            with pytest.raises(CapabilityError, match="not ready"):
                await cap.invoke("prompt", wake("bb", ident), None)
        assert await cap.invoke("prompt", wake("bb", "thr_target", text), None) == {"delivered": True}
