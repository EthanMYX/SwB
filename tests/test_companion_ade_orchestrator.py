import asyncio
from importlib.resources import files

import pytest
from test_companion_ade import connected, executable, until_reply, wake
from test_companion_ade import isolated as isolated
from test_companion_ade import poll_clock as poll_clock

from switchboard.companion.caps._ade_manifest import drivers, manifest
from switchboard.companion.caps.ade import AdeCapability
from switchboard.companion.caps.base import CapabilityError


def test_orchestrator_preset_loads(isolated):
    presets, errors = drivers()
    raw = files("switchboard.companion.caps").joinpath("ade_presets", "orchestrator.json").read_bytes()
    assert "orchestrator.json" not in errors
    assert presets["orchestrator"] == manifest(raw)


@pytest.mark.parametrize("mode", ["chat", "tui"])
async def test_orchestrator_lists_sends_and_reads(isolated, monkeypatch, poll_clock, mode):
    root, _ = isolated
    monkeypatch.setenv("AO_SESSION_ID", "ao-caller")
    monkeypatch.setenv("AO_RUN_FILE", str(root / "run.json"))
    monkeypatch.setenv("AO_DATA_DIR", str(root / "data"))
    text = '--steer\nKeep {caller}, "quotes", and = ✓ in one argument'
    executable(root, "ao", f'''
import json, os, sys
from pathlib import Path

args = sys.argv[1:]
root = Path(__file__).parent
assert Path(os.environ["AO_RUN_FILE"]) == root / "run.json"
assert Path(os.environ["AO_DATA_DIR"]) == root / "data"
assert "AO_SESSION_ID" not in os.environ
if args == ["version"]:
    print("dev")
elif args == ["session", "ls", "--all", "--json"]:
    rows = [
        {{"id": "ao-target", "displayName": "Fix tests", "activity": "idle", "status": "pr_open"}},
        {{"id": "ao-input", "activity": "waiting_input"}},
        {{"id": "ao-running", "activity": "active"}},
        {{"id": "ao-blocked", "activity": "blocked"}},
        {{"id": "ao-exited", "activity": "exited"}},
        {{"id": "ao-ended", "activity": "idle", "isTerminated": True}},
        {{"id": "ao-unknown", "status": "no_signal"}},
        {{"id": "ao-caller", "activity": "idle"}},
    ]
    for row in rows:
        row.setdefault("isTerminated", False)
    print(json.dumps({{"data": rows, "meta": {{"hiddenTerminatedCount": 0, "hiddenOrchestratorCount": 0}}}}))
elif args == ["send", "--session", "ao-target", "--message=" + {text!r}]:
    (root / "sent").write_text(args[-1].split("=", 1)[1])
elif args == ["session", "get", "ao-target", "--transcript", "200", "--cap", "0", "--json"]:
    text = (root / "sent").read_text()
    marker = root / "read"
    streaming = not marker.exists()
    marker.touch()
    if {mode!r} == "tui":
        raise SystemExit(1)
    user = {{"kind": "message", "role": "user", "text": text, "streaming": False}}
    entries = [
        {{**user, "text": user["text"] + " (unrelated)"}},
        {{"kind": "message", "role": "assistant", "text": "Earlier answer", "streaming": False}},
        user,
        {{"kind": "activity", "text": "Tool output"}},
        {{"kind": "message", "role": "assistant", "text": "AO answer", "streaming": streaming}},
    ]
    if not streaming:
        entries.append({{"kind": "message", "role": "assistant", "text": "Later answer", "streaming": False}})
    print(json.dumps({{"session": {{"id": "ao-target", "mode": "chat"}}, "transcript": {{"entries": entries}}}}))
else:
    raise SystemExit(2)
''')
    async with connected(cap := AdeCapability()) as events:
        result = await cap.invoke("list", {}, None)
        rows = result["sessions"]
        assert [(row["session"], row["state"]) for row in rows] == [
            ("ao-target", "idle"), ("ao-input", "idle"), ("ao-running", "working"),
            ("ao-blocked", "blocked"), ("ao-unknown", "unknown"), ("ao-caller", "idle"),
        ]
        assert rows[0]["name"] == "Fix tests"
        assert rows[0]["dir"] == ""
        for ident in ("ao-running", "ao-blocked", "ao-exited", "ao-ended", "ao-unknown"):
            with pytest.raises(CapabilityError, match="not ready"):
                await cap.invoke("prompt", wake("orchestrator", ident, text), None)
        assert await cap.invoke("prompt", wake("orchestrator", "ao-target", text), None) == {"delivered": True}
        assert (root / "sent").read_text() == text
        if mode == "tui":
            async with asyncio.timeout(2):
                while not (root / "read").exists():
                    await asyncio.sleep(0.02)
            assert not any(kind == "ade.reply" for kind, _ in events)
            return
        assert await until_reply(events) == [
            {"session": "ao-target", "conversation": "h_wake", "agent": "orchestrator", "text": "AO answer"},
        ]
        assert poll_clock.now == 1
