from __future__ import annotations

import json
import os
import stat
import sys
from pathlib import Path

import pytest

from switchboard.companion.caps import registry, rex
from switchboard.companion.caps.base import CapabilityError, CompanionContext, JobContext
from switchboard.companion.harness import Harness

pytestmark = pytest.mark.skipif(os.name != "posix", reason="The stub rex command is a POSIX script")

STUB = Path(__file__).parent / "fixtures" / "rex_stub.py"
LOCAL = "01a228fd-1b76-7a41-9088-ebf4cf265b06"
SECOND = "01a228ff-9f3f-7d7f-86b3-d3ae0109a36c"
REMOTE = "01a22902-516f-7ab1-8221-36ec13f6ad05"
SESSION = "session:01a228fd-1b76-71c9-b22e-15030ae8c0f7"
OTHER = "session:01a22903-0000-7000-8000-000000000001"
FIXED = ["--autostart=false", "--color=never", "--timeout=5s"]
HOSTILE = "'; rm -rf ~; echo \"$(whoami)\" \x60id\x60 && --server=evil -b other\n$HOME | tee /tmp/x\ttab"


def _block(pane, label="shell", creator="com.superlogical.terminal", **process):
    return {"block_id": f"block:{pane}", "label": label, "creator_name": creator,
            "flavor": f"{creator}.shell", "placement": "placed", "process": {"foreground": process} if process else {}}


def _state(**hosts):
    return {"hosts": {"": {"sessions": [
        {"session_id": SESSION, "label": "api", "blocks": [
            _block(LOCAL, "agent", name="claude", argv0="claude", cwd="/private/work/api"),
            _block(SECOND, name="node", argv0="node", script="/opt/lib/node_modules/@google/gemini-cli/dist/index.js"),
            _block("01a228ff-0000-7d7f-86b3-d3ae0109a36c", "editor", creator="com.superlogical.editor"),
            {"block_id": "block:not-a-uuid", "label": "bad", "creator_name": "com.superlogical.terminal"},
        ]},
        {"session_id": "session:bad id", "label": "skipped", "blocks": []},
    ]}, **hosts}}


def _without_first_pane():
    state = _state()
    state["hosts"][""]["sessions"][0]["blocks"].pop(0)
    return state


class Stub:
    def __init__(self, state_file, log):
        self.state_file, self.log = state_file, log

    def write(self, value):
        self.state_file.write_text(json.dumps(value))

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def clear(self):
        self.log.unlink(missing_ok=True)


@pytest.fixture
def stub(tmp_path, monkeypatch):
    folder = tmp_path / "bin"
    folder.mkdir()
    path = folder / "rex"
    path.write_text(f"#!{sys.executable}\n" + STUB.read_text())
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    result = Stub(tmp_path / "state.json", tmp_path / "log.jsonl")
    result.write(_state())
    monkeypatch.setenv("PATH", str(folder))
    monkeypatch.delenv("REX_BIN_DIR", raising=False)
    monkeypatch.delenv(rex.HOSTS_ENV, raising=False)
    monkeypatch.setenv("REX_STUB_STATE", str(result.state_file))
    monkeypatch.setenv("REX_STUB_LOG", str(result.log))
    monkeypatch.setattr(rex, "_SUBMIT_DELAY_S", 0)
    return result


@pytest.fixture
def shared(monkeypatch):
    value = Harness()
    monkeypatch.setattr(rex, "harness", lambda: value)
    return value


def job():
    async def unused(*_):
        raise AssertionError

    return JobContext("job", unused, unused)


def prompt(text="Review this change.", session=LOCAL):
    return {"session": session, "text": text, "conversation": "conv", "agent": "claude-code"}


def test_missing_binary_is_one_clear_reason(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.delenv("REX_BIN_DIR", raising=False)
    assert rex.RexCapability().available() == "Rex is unavailable on this device."
    available, unavailable = registry(("rex",), tmp_path)
    assert available == {} and unavailable == {"rex": "Rex is unavailable on this device."}


@pytest.mark.parametrize("version", ['{"api_revision": 23}', '{"rex_version": "0.0.9"}', "not json", '{"api_revision": "24"}'])
def test_old_or_unknown_rex_is_reported(stub, version):
    stub.write({**_state(), "version": version})
    assert rex.RexCapability().available() == "Update Rex to API revision 24 or later to use it with SwB."


def test_rex_without_a_json_version_is_reported_as_old(stub):
    stub.write({**_state(), "version_exit": 2})
    assert rex.RexCapability().available() == "Update Rex to API revision 24 or later to use it with SwB."


def test_rex_that_cannot_start_is_unavailable(stub, tmp_path):
    (tmp_path / "bin" / "rex").write_text("#!/nonexistent/interpreter\n")
    assert rex.RexCapability().available() == "Rex is unavailable on this device."


def test_current_rex_is_available_and_prefers_the_rex_bin_dir(stub, tmp_path, monkeypatch):
    assert rex.RexCapability().available() is None
    assert stub.calls() == [{"argv": [*FIXED, "version", "--json"], "stdin": ""}]
    assert registry(("rex",), tmp_path)[0]["rex"].title == "Rex"
    monkeypatch.setenv("REX_BIN_DIR", str(tmp_path / "bin"))
    monkeypatch.setenv("PATH", str(tmp_path))
    assert rex.RexCapability().available() is None


@pytest.mark.parametrize("hosts", ["-S evil", "studio,--server=x", "a b", "x" * 65])
def test_host_labels_are_validated_before_any_call(stub, monkeypatch, hosts):
    monkeypatch.setenv(rex.HOSTS_ENV, hosts)
    assert rex.RexCapability().available() == "Set SWB_REX_HOSTS to Rex host labels from rex hosts, separated by commas."
    assert stub.calls() == []


async def test_list_discovers_terminal_panes_only(stub):
    out = await rex.RexCapability().invoke("list", {}, job())
    assert out == {"sessions": [
        {"harness": "rex", "session": LOCAL, "agent": "claude", "name": "api agent", "dir": "api",
         "state": "unknown", "detail": ""},
        {"harness": "rex", "session": SECOND, "agent": "gemini", "name": "api shell", "dir": "",
         "state": "unknown", "detail": ""},
    ]}
    calls = [call["argv"] for call in stub.calls()]
    assert calls[:2] == [[*FIXED, "ls", "--json"], [*FIXED, "block", "ls", f"--session={SESSION}", "--json"]]
    assert sorted(calls[2:]) == sorted([*FIXED, "block", "call", f"--block=block:{pane}", "process"] for pane in (LOCAL, SECOND))
    with pytest.raises(CapabilityError, match="List takes no arguments"):
        await rex.RexCapability().invoke("list", {"all": True}, job())


async def test_prompt_pastes_text_on_stdin_and_never_in_argv(stub, shared):
    assert await rex.RexCapability().invoke("prompt", prompt(HOSTILE), job()) == {"delivered": True}
    calls = stub.calls()
    paste, submit = calls[-2:]
    assert paste["argv"] == [*FIXED, "api", "call", "block.event", "-"]
    assert json.loads(paste["stdin"]) == {"session_id": SESSION, "block_id": f"block:{LOCAL}",
                                         "event": {"type": "paste", "payload": {"text": HOSTILE}}}
    assert submit == {"argv": [*FIXED, "send", f"--block=block:{LOCAL}"], "stdin": "\r"}
    assert not any(part in arg for call in calls for arg in call["argv"] for part in ("rm -rf", "whoami", "evil", "$HOME"))
    assert shared.pending([f"rex:{LOCAL}"]).conversation == "conv"


async def test_prompt_accepts_unicode_and_the_full_limit(stub, shared):
    text = "café ✓ " + "x" * (60_000 - 7)
    await rex.RexCapability().invoke("prompt", prompt(text), job())
    assert json.loads(stub.calls()[-2]["stdin"])["event"]["payload"]["text"] == text


@pytest.mark.parametrize(("args", "message"), [
    (prompt(session="w1:p1"), "Choose a Rex pane ID"),
    (prompt(session=f"block:{LOCAL}"), "Choose a Rex pane ID"),
    (prompt(session="--help"), "Choose a Rex pane ID"),
    (prompt("first\rsecond"), "unsupported characters"),
    (prompt("bell \x07"), "unsupported characters"),
    (prompt("paste end \x1b[201~ escape"), "unsupported characters"),
    ({"session": LOCAL, "text": "x"}, "Provide a session"),
])
async def test_invalid_prompts_spawn_nothing(stub, shared, args, message):
    with pytest.raises(CapabilityError, match=message):
        await rex.RexCapability().invoke("prompt", args, job())
    assert stub.calls() == [] and not shared.wakes


async def test_closed_pane_is_reported_and_records_no_wake(stub, shared):
    cap = rex.RexCapability()
    with pytest.raises(CapabilityError, match=r"^The Rex pane is closed\.$"):
        await cap.invoke("prompt", prompt(session="01a228fd-9999-7a41-9088-ebf4cf265b06"), job())
    assert LOCAL in cap._panes
    stub.write(_without_first_pane())
    stub.clear()
    with pytest.raises(CapabilityError, match=r"^The Rex pane is closed\.$"):
        await cap.invoke("prompt", prompt(), job())
    assert [call["argv"][len(FIXED):][:3] for call in stub.calls()] == [["api", "call", "block.event"]]
    assert LOCAL not in cap._panes and not shared.wakes


async def test_unreachable_server_is_a_fixed_error(stub):
    stub.write({"hosts": {}})
    with pytest.raises(CapabilityError, match=r"^The Rex server is unreachable\.$"):
        await rex.RexCapability().invoke("list", {}, job())


async def test_configured_hosts_are_listed_and_addressed(stub, shared, monkeypatch):
    studio = {"sessions": [{"session_id": OTHER, "label": "build", "blocks": [
        _block(REMOTE, name="codex", argv0="codex", cwd="/srv/build"),
        _block(LOCAL, "duplicate", name="zsh"),
    ]}]}
    stub.write(_state(studio=studio))
    monkeypatch.setenv(rex.HOSTS_ENV, " studio , offline ,studio")
    cap = rex.RexCapability()
    rows = {row["session"]: row for row in (await cap.invoke("list", {}, job()))["sessions"]}
    assert rows[REMOTE] == {"harness": "rex", "session": REMOTE, "agent": "codex", "name": "build shell", "dir": "build",
                            "state": "unknown", "detail": "host studio"}
    assert rows[LOCAL]["name"] == "api agent" and rows[LOCAL]["detail"] == ""
    hosts = {next((arg for arg in call["argv"] if arg.startswith("--server=")), "") for call in stub.calls()}
    assert hosts == {"", "--server=studio", "--server=offline"}
    stub.clear()
    await cap.invoke("prompt", prompt(session=REMOTE), job())
    assert [call["argv"][:4] for call in stub.calls()] == [[*FIXED, "--server=studio"]] * 2
    cap._panes = await cap._list()
    stub.write(_state())
    assert REMOTE in await cap._list()
    stub.write({"hosts": {}})
    with pytest.raises(CapabilityError, match="unreachable"):
        await cap._list()


async def test_reconcile_reports_panes_and_ends_closed_ones(stub, shared):
    emitted = []

    async def emit(kind, payload):
        emitted.append((kind, payload))
        return {}

    ctx = CompanionContext("companion", emit)
    cap = rex.RexCapability()
    await cap._reconcile(ctx)
    assert [(kind, payload["session"], payload["state"]) for kind, payload in emitted] == [
        ("rex.session", LOCAL, "unknown"), ("rex.session", SECOND, "unknown")]
    await cap.invoke("prompt", prompt(), job())
    assert shared.pending([f"rex:{LOCAL}"])
    stub.write(_without_first_pane())
    emitted.clear()
    await cap._reconcile(ctx)
    assert emitted == [("rex.session", {"harness": "rex", "session": LOCAL, "agent": "claude", "name": "api agent",
                                        "dir": "api", "state": "ended", "detail": ""})]
    assert not shared.pending([f"rex:{LOCAL}"])


@pytest.mark.parametrize(("process", "agent"), [
    ({"name": "agy", "argv0": "agy"}, "antigravity"),
    ({"name": "node", "argv0": "node", "script": "/opt/lib/node_modules/@google/gemini-cli/dist/index.js"}, "gemini"),
])
def test_agent_names_terminal_agents(process, agent):
    assert rex._agent(process) == agent
