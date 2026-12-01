from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import sys
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import pytest

from switchboard.companion.caps.ade import AdeCapability
from switchboard.companion.caps.base import CompanionContext
from switchboard.companion.harness import Harness

TMUX = shutil.which("tmux")


def executable(root: Path, name: str, code: str) -> None:
    path = root / name
    path.write_text(f"#!{sys.executable}\n{code}")
    path.chmod(0o700)


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    monkeypatch.setenv("PATH", str(bin_dir))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    for name in ("TMUX", "CMUX_SURFACE_ID", "ORCA_TERMINAL_HANDLE", "PASEO_AGENT_ID"):
        monkeypatch.delenv(name, raising=False)
    monitor = Harness()
    monkeypatch.setattr("switchboard.companion.caps.ade.harness", lambda: monitor)
    return tmp_path, bin_dir, monitor


@asynccontextmanager
async def connected(cap):
    events = []

    async def emit(kind, payload):
        events.append((kind, payload))
        return {}

    assert cap.available() is None
    task = asyncio.create_task(cap.run(CompanionContext("device", emit)))
    try:
        await asyncio.sleep(0)
        yield events
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def wake(driver, session, text, conversation="h_wake"):
    return {"harness": driver, "session": session, "text": text, "conversation": conversation, "agent": driver}


@pytest.fixture
def tmux_server(isolated, monkeypatch):
    if TMUX is None:
        pytest.skip("tmux is unavailable")
    root, bin_dir, monitor = isolated
    sockets = root / "tmux"
    sockets.mkdir(mode=0o700)
    monkeypatch.setenv("TMUX_TMPDIR", str(sockets))
    (bin_dir / "tmux").symlink_to(TMUX)
    env = {"PATH": "/usr/bin:/bin", "TMUX_TMPDIR": str(sockets), "HOME": str(root)}

    def tmux(*args: str) -> str:
        return subprocess.run([TMUX, "-f", "/dev/null", *args], env=env, check=True, capture_output=True,
                              text=True, timeout=10).stdout

    try:
        yield root, bin_dir, monitor, tmux
    finally:
        subprocess.run([TMUX, "kill-server"], env=env, capture_output=True, timeout=10)


async def until(predicate, timeout=8):
    async with asyncio.timeout(timeout):
        while not (value := predicate()):
            await asyncio.sleep(0.05)
    return value


async def test_claude_squad_message_reaches_a_real_tmux_session(tmux_server):
    root, bin_dir, monitor, tmux = tmux_server
    executable(bin_dir, "cs", "raise SystemExit(0)")
    received = root / "received.txt"
    agent = f"exec {sys.executable} -u -c 'import sys; [open(sys.argv[1], \"a\").write(line) for line in sys.stdin]' {received}"
    tmux("new-session", "-d", "-s", "claudesquad_demo", "-c", str(root), agent)
    tmux("new-session", "-d", "-s", "plain", "sleep 600")
    async with connected(cap := AdeCapability()) as events:
        found = await cap.invoke("list", {}, None)
        rows = [(row["harness"], row["session"], row["dir"], row["state"]) for row in found["sessions"]]
        assert ("claude-squad", "claudesquad_demo", root.name, "idle") in rows
        assert all(row[1] != "plain" for row in rows)
        message = "Hello from SwB; $(touch nothing)"
        assert await cap.invoke("prompt", wake("claude-squad", "claudesquad_demo", message), None) == {"delivered": True}
        assert monitor.pending(["ade:claude-squad:claudesquad_demo"]).conversation == "h_wake"
        assert await until(lambda: received.exists() and received.read_text()) == message + "\n"
        assert not (root / "nothing").exists()
        assert tmux("list-buffers") == ""
        assert [kind for kind, _ in events][:1] == ["ade.session"]


async def test_emdash_lists_only_its_tmux_sessions_and_delivers(tmux_server):
    root, bin_dir, monitor, tmux = tmux_server
    received = root / "emdash.txt"
    agent = f"exec {sys.executable} -u -c 'import sys; [open(sys.argv[1], \"a\").write(line) for line in sys.stdin]' {received}"
    tmux("new-session", "-d", "-s", "fix-login-0123456789", agent)
    tmux("set-option", "-t", "fix-login-0123456789", "@emdash_identity", "v1:eyJ2ZXJzaW9uIjoxfQ")
    tmux("new-session", "-d", "-s", "claudesquad_other", "sleep 600")
    async with connected(cap := AdeCapability()):
        found = await cap.invoke("list", {}, None)
        sessions = {(row["harness"], row["session"]) for row in found["sessions"]}
        assert ("emdash", "fix-login-0123456789") in sessions
        assert ("emdash", "claudesquad_other") not in sessions
        assert await cap.invoke("prompt", wake("emdash", "fix-login-0123456789", "Run the tests"), None) == {
            "delivered": True}
        assert await until(lambda: received.exists() and received.read_text()) == "Run the tests\n"


async def test_agent_of_empires_round_trip_through_a_fake_cli(isolated):
    root, bin_dir, monitor = isolated
    log = root / "aoe.log"
    executable(bin_dir, "aoe", f'''
import json, sys
args = sys.argv[1:]
if args == ["list", "--json", "--state", "live"]:
    print(json.dumps([
        {{"id": "a1b2c3", "title": "Login fix", "path": "/work/app", "state": "live"}},
        {{"id": "d4e5f6", "title": "Old", "path": "/work/old", "state": "archived"}},
    ]))
elif args[:3] == ["send", "--no-revive", "a1b2c3"] and args[3] == "--":
    open({str(log)!r}, "w").write(json.dumps(args[4:]))
    print("Sent message to 'Login fix'")
else:
    raise SystemExit(2)
''')
    async with connected(cap := AdeCapability()):
        found = await cap.invoke("list", {}, None)
        assert [(row["session"], row["name"], row["dir"]) for row in found["sessions"]] == [
            ("a1b2c3", "Login fix", "app")]
        message = "--help\nSecond line"
        assert await cap.invoke("prompt", wake("agent-of-empires", "a1b2c3", message), None) == {"delivered": True}
        assert json.loads(log.read_text()) == [message]
        assert monitor.pending(["ade:agent-of-empires:a1b2c3"]).conversation == "h_wake"
