from __future__ import annotations

import json
import os
import re
import select
import shutil
import socket
import stat
import subprocess
import sys
import time
from contextlib import ExitStack
from importlib.resources import files
from pathlib import Path
from tempfile import NamedTemporaryFile, mkdtemp
from typing import Any

from ..connect import AGENT_RE
from .harness import LOCAL_SESSION_ID, REX_PANE_ID, reply_text
from .memory import MEMORY_CONTENT_LIMIT, memory_filename, memory_source_key
from .state import CompanionState, state_path

STDIN_LIMIT = 1024 * 1024
STDIN_IDLE_TIMEOUT = 2.0
LINE_LIMIT = 64 * 1024
SOCKET_TIMEOUT = 0.5

EVENT_STATES = {
    "claude-code": {
        "SessionStart": "idle",
        "UserPromptSubmit": "working",
        "PreToolUse": "working",
        "PermissionRequest": "blocked",
        "Stop": "done",
        "StopFailure": "idle",
        "SessionEnd": "ended",
    },
    "antigravity": {
        "SessionStart": "idle",
        "PreInvocation": "working",
        "Stop": "done",
    },
    "codex": {
        "SessionStart": "idle",
        "UserPromptSubmit": "working",
        "PreToolUse": "working",
        "PermissionRequest": "blocked",
        "Stop": "done",
        "Interrupt": "idle",
        "SessionEnd": "ended",
    },
}
NOTIFICATION_STATES = {
    "claude-code": {
        "permission_prompt": "blocked",
        "elicitation_dialog": "blocked",
        "agent_needs_input": "blocked",
        "idle_prompt": "idle",
    },
}
FINAL_FIELDS = {
    "claude-code": ("Stop", "last_assistant_message"),
    "antigravity": ("Stop", "text"),
    "codex": ("Stop", "last_assistant_message"),
}
NEUTRAL_STATES = {state: state for state in ("working", "blocked", "idle", "done", "ended")} | {"start": "idle"}
ADE_ENV = {
    "conductor": (("CONDUCTOR_WORKSPACE_NAME", "CONDUCTOR_WORKSPACE_PATH"), ()),
    "paseo": (("PASEO_WORKTREE_PATH",), ("PASEO_WORKSPACE_ID", "PASEO_TERMINAL_ID", "PASEO_AGENT_ID")),
    "orca": (("ORCA_WORKSPACE_NAME", "ORCA_WORKTREE_PATH"), ("ORCA_PANE_KEY", "ORCA_TERMINAL_HANDLE", "ORCA_WORKTREE_ID")),
}
_IDENTIFIER = re.compile(r"[A-Za-z0-9_.:-]{1,128}")


def supported() -> bool:
    return sys.platform in ("linux", "darwin") and hasattr(socket, "AF_UNIX")


def socket_path() -> Path:
    return state_path().with_name("hooks.sock")


def event_state(harness: str, event: str, notification: str) -> str | None:
    if event in NEUTRAL_STATES:
        return NEUTRAL_STATES[event]
    if event == "Notification":
        return NOTIFICATION_STATES.get(harness, {}).get(notification)
    return EVENT_STATES.get(harness, {}).get(event)


def _identifier(value: object) -> str:
    return value if isinstance(value, str) and _IDENTIFIER.fullmatch(value) else ""


def wake_subscription(harness: object, session: object) -> tuple[str, str] | None:
    if (isinstance(harness, str) and AGENT_RE.fullmatch(harness)
            and isinstance(session, str) and LOCAL_SESSION_ID.fullmatch(session)):
        return harness, session
    return None


def _label(value: object) -> str:
    if not isinstance(value, str):
        return ""
    leaf = value.replace("\\", "/").rstrip("/").rsplit("/", 1)[-1].strip()[:64]
    return leaf if leaf not in (".", "..") and leaf.isprintable() else ""


def _read_local(root: Path, parts: tuple[str, ...], limit: int) -> str | None:
    with ExitStack() as stack:
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
        directory = os.open(root, flags)
        stack.callback(os.close, directory)
        for part in parts[:-1]:
            directory = os.open(part, flags, dir_fd=directory)
            stack.callback(os.close, directory)
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        stack.callback(os.close, fd)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_size > 4 * limit:
            return None
        with open(fd, encoding="utf-8", newline="", closefd=False) as stream:
            text = stream.read(limit + 1)
        return text if len(text) <= limit else None


def _auto_memory(value: dict[str, Any]) -> dict[str, str] | None:
    tool = value.get("tool_input")
    raw = tool.get("file_path") if isinstance(tool, dict) else None
    if value.get("tool_name") not in ("Write", "Edit", "MultiEdit") or not isinstance(raw, str):
        return None
    target = Path(raw)
    if not target.is_absolute() or not memory_filename(target.name):
        return None
    if (state := CompanionState.load(state_path())) is not None and not state.memory_sync:
        return None
    target = target.resolve(strict=True)
    if not memory_filename(target.name):
        return None
    default = Path.home() / ".claude"
    config = Path(os.environ.get("CLAUDE_CONFIG_DIR") or default).expanduser().resolve()
    roots = tuple(dict.fromkeys((config, default.resolve())))
    for root in roots:
        if target.is_relative_to(root):
            parts = target.relative_to(root).parts
            if len(parts) == 4 and parts[0] == "projects" and parts[2] == "memory":
                key = f"{parts[1]}/{parts[3]}"
                if memory_source_key(key) and (content := _read_local(root, parts, MEMORY_CONTENT_LIMIT)) is not None:
                    return {"path": key, "content": content, "kind": "auto-memory"}
                return None
    for root in roots:
        try:
            raw_settings = _read_local(root, ("settings.json",), 65_536)
            settings = json.loads(raw_settings) if raw_settings is not None else None
            directory = settings.get("autoMemoryDirectory") if isinstance(settings, dict) else None
            if isinstance(directory, str) and directory:
                custom = Path(directory).expanduser()
                if custom.is_absolute() and (custom := custom.resolve(strict=True)) == target.parent:
                    key = f"{custom.name}/{target.name}"
                    if memory_source_key(key) and (content := _read_local(custom, (target.name,), MEMORY_CONTENT_LIMIT)) is not None:
                        return {"path": key, "content": content, "kind": "auto-memory"}
        except (OSError, ValueError, RuntimeError):
            continue
    return None


def event_payload(
    harness: object, value: object, *, from_stdin: bool = False, pane_id: object = None, rex_block: object = None,
) -> dict[str, Any] | None:
    if not isinstance(harness, str) or not AGENT_RE.fullmatch(harness) or not isinstance(value, dict):
        return None
    neutral_stdin = from_stdin and "event" in value and "session" in value
    event = value.get("event" if neutral_stdin else "hook_event_name")
    if not isinstance(event, str):
        return None
    neutral = neutral_stdin if from_stdin else event in NEUTRAL_STATES
    if neutral:
        session = value.get("session" if from_stdin else "session_id")
        if event not in NEUTRAL_STATES or not wake_subscription(harness, session):
            return None
    else:
        session = _identifier(value.get("session_id"))
        if not session or harness not in EVENT_STATES or event in NEUTRAL_STATES:
            return None
    raw_notification = value.get("notification_type")
    notification = raw_notification if event == "Notification" and isinstance(raw_notification, str) else ""
    result: dict[str, Any] = {"harness": harness, "session_id": session, "hook_event_name": event}
    if harness == "claude-code" and event == "PostToolUse":
        memory = _auto_memory(value) if from_stdin else value.get("memory")
        if (not isinstance(memory, dict) or memory.get("kind") != "auto-memory"
                or not memory_source_key(memory.get("path")) or not isinstance(content := memory.get("content"), str)
                or len(content) > MEMORY_CONTENT_LIMIT):
            return None
        result["memory"] = {key: memory[key] for key in ("path", "content", "kind")}
    elif event_state(harness, event, notification) is None:
        return None
    if notification:
        result["notification_type"] = notification
    if directory := _label(value.get("cwd" if from_stdin and not neutral else "dir")):
        result["dir"] = directory
    name = _label(value.get("name")) if neutral or not from_stdin else ""
    if from_stdin:
        for ade, (labels, markers) in ADE_ENV.items():
            ade_name = next((label for key in labels if (label := _label(os.environ.get(key)))), "")
            if ade_name or any(os.environ.get(key) for key in markers):
                result["ade"] = ade
                name = ade_name or name or result.get("dir", "")
                break
    elif isinstance(value.get("ade"), str) and value["ade"] in ADE_ENV:
        result["ade"] = value["ade"]
    if name:
        result["name"] = name
    if pane := _identifier(pane_id if from_stdin else value.get("pane_id")):
        result["pane_id"] = pane
    block = value.get("rex_block") if not from_stdin else rex_block.removeprefix("block:") if isinstance(rex_block, str) else None
    if isinstance(block, str) and REX_PANE_ID.fullmatch(block):
        result["rex_block"] = block
    final_event, field = ("done", "text") if neutral else FINAL_FIELDS[harness]
    if event == final_event:
        answer = value.get(field if from_stdin else "text")
        if isinstance(answer, str) and (text := reply_text(answer)):
            result["text"] = text
        if neutral and "conversation" in value:
            result["conversation"] = _identifier(value["conversation"])
    return result


def antigravity_event(event: str, value: object) -> dict[str, Any] | None:
    """Antigravity CLI names the event in the hook command and the session in conversationId."""
    if not isinstance(value, dict) or event not in EVENT_STATES["antigravity"]:
        return None
    if event == "Stop" and value.get("fullyIdle") is not True:
        return None
    paths = value.get("workspacePaths")
    return {"session_id": value.get("conversationId"), "hook_event_name": event,
            "cwd": paths[0] if isinstance(paths, list) and paths else None}


def _read_stdin() -> dict[str, Any] | None:
    fd = sys.stdin.fileno()
    raw = bytearray()
    while select.select([fd], [], [], STDIN_IDLE_TIMEOUT)[0]:
        chunk = os.read(fd, min(65536, STDIN_LIMIT + 1 - len(raw)))
        raw.extend(chunk)
        if len(raw) > STDIN_LIMIT:
            return None
        if chunk and select.select([fd], [], [], 0)[0]:
            continue
        if raw.rstrip(b" \t\r\n").endswith(b"}"):
            try:
                value = json.loads(raw.decode("utf-8"))
            except ValueError:
                pass
            else:
                return value if isinstance(value, dict) else None
        if not chunk:
            break
    return None


def _install_amp_plugin() -> None:
    config = Path(os.environ.get("XDG_CONFIG_HOME") or "")
    if not config.is_absolute():
        config = Path.home() / ".config"
    directory = config / "amp" / "plugins"
    destination = directory / "swb.ts"
    try:
        plugin = files("switchboard").joinpath("companion", "amp", "swb.ts").read_bytes()
        directory.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=directory, prefix=".swb-", delete_on_close=False) as stream:
            stream.write(plugin)
            stream.close()
            Path(stream.name).replace(destination)
    except OSError:
        raise SystemExit("Unable to install the Amp plugin.") from None
    print(f"Installed the Amp plugin at {destination}")


PLUGINS = {
    "antigravity": ("Antigravity CLI", (("agy", "plugin", "install", "{dir}"),)),
    "openclaw": ("OpenClaw", (("npm", "ci", "--omit=dev", "--prefix", "{dir}"),
                              ("openclaw", "plugins", "install", "--link", "--force", "--accept-capabilities", "{dir}"))),
}


def plugin_source(name: str) -> Path:
    packaged = files("switchboard").joinpath("plugins", name)
    if packaged.is_dir():
        return Path(str(packaged))
    return Path(__file__).resolve().parents[3] / "integrations" / name


def _install_plugin(name: str) -> None:
    app, commands = PLUGINS[name]
    config = Path(os.environ.get("XDG_CONFIG_HOME") or "")
    if not config.is_absolute():
        config = Path.home() / ".config"
    destination = config / "swb" / "plugins" / name
    source = plugin_source(name)
    if not source.is_dir():
        raise SystemExit(f"Reinstall swb-one to get the {app} plugin.")
    try:
        destination.parent.mkdir(parents=True, exist_ok=True)
        staging = Path(mkdtemp(dir=destination.parent, prefix=f".{name}-"))
        shutil.copytree(source, staging, dirs_exist_ok=True, ignore=shutil.ignore_patterns("node_modules", "dist", "test"))
        if destination.exists():
            shutil.rmtree(destination)
        staging.replace(destination)
    except OSError:
        raise SystemExit(f"Unable to copy the {app} plugin to {destination}.") from None
    for command in commands:
        argv = [part.format(dir=destination) for part in command]
        if shutil.which(argv[0]) is None:
            raise SystemExit(f"Install {argv[0]} and run swb hook {name} --install-plugin again.")
        if subprocess.run(argv, stdin=subprocess.DEVNULL).returncode:
            raise SystemExit(f"{' '.join(argv[:3])} stopped with an error. Fix it and run swb hook {name} --install-plugin again.")
    print(f"Installed the {app} plugin from {destination}")


def run(args: list[str]) -> None:
    if args in (["-h"], ["--help"]):
        print("Usage\n  swb hook {" + ",".join(EVENT_STATES) + "}")
        print("  swb hook antigravity <event>\n  swb hook <name>\n  swb hook <name> --wakes <session>")
        print("  swb hook {amp,antigravity,openclaw} --install-plugin")
        print("Forward a local agent event from standard input or stream wakes for a session.")
        return
    if args == ["amp", "--install-plugin"]:
        _install_amp_plugin()
        return
    if len(args) == 2 and args[0] in PLUGINS and args[1] == "--install-plugin":
        _install_plugin(args[0])
        return
    stream = len(args) == 3 and args[1] == "--wakes" and wake_subscription(args[0], args[2])
    antigravity = len(args) == 2 and args[0] == "antigravity"
    if not supported() or not (stream or antigravity or len(args) == 1 and AGENT_RE.fullmatch(args[0])):
        return
    try:
        path = socket_path()
        parent = path.parent.lstat()
        info = path.lstat()
        uid = os.getuid()
        if (not stat.S_ISDIR(parent.st_mode) or parent.st_uid != uid or stat.S_IMODE(parent.st_mode) != 0o700
                or not stat.S_ISSOCK(info.st_mode) or info.st_uid != uid or stat.S_IMODE(info.st_mode) != 0o600):
            return
        if stream:
            payload = {"harness": stream[0], "wakes": stream[1]}
        else:
            value = _read_stdin()
            if antigravity:
                value = antigravity_event(args[1], value)
            payload = event_payload(args[0], value, from_stdin=True, pane_id=os.environ.get("HERDR_PANE_ID"),
                                    rex_block=os.environ.get("REX_BLOCK"))
            if payload is None:
                return
        line = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(SOCKET_TIMEOUT)
            deadline = time.monotonic() + SOCKET_TIMEOUT
            client.connect(str(path))
            client.settimeout(max(0.001, deadline - time.monotonic()))
            client.sendall(line)
            if stream:
                parent_pid = os.getppid()
                client.settimeout(1)
                while os.getppid() == parent_pid:
                    try:
                        chunk = client.recv(LINE_LIMIT)
                    except TimeoutError:
                        continue
                    if not chunk:
                        break
                    rest = memoryview(chunk)
                    while rest:
                        rest = rest[os.write(sys.stdout.fileno(), rest):]
    except (OSError, ValueError, RuntimeError, KeyboardInterrupt):
        pass
