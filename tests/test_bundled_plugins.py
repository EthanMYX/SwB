import os
import subprocess
import sys
from pathlib import Path

import pytest

from switchboard.companion.hook import plugin_source


def _fake_tool(bin_dir: Path, name: str, log: Path, code: int = 0) -> None:
    tool = bin_dir / name
    tool.write_text(f'#!/bin/sh\necho "{name} $*" >> "{log}"\nexit {code}\n')
    tool.chmod(0o755)


def _run(tmp_path, name, tools, code=0):
    home, bin_dir, log = tmp_path / "home", tmp_path / "bin", tmp_path / "calls.log"
    bin_dir.mkdir(exist_ok=True)
    for tool in tools:
        _fake_tool(bin_dir, tool, log, code)
    env = {**os.environ, "HOME": str(home), "PATH": f"{bin_dir}:/usr/bin:/bin"}
    env.pop("XDG_CONFIG_HOME", None)
    proc = subprocess.run([sys.executable, "-m", "switchboard", "hook", name, "--install-plugin"],
                          env=env, capture_output=True, text=True, timeout=30)
    return proc, home / ".config" / "swb" / "plugins" / name, log


@pytest.mark.parametrize("name", ["antigravity", "openclaw"])
def test_plugin_source_is_bundled(name):
    source = plugin_source(name)
    manifest = "plugin.json" if name == "antigravity" else "openclaw.plugin.json"
    assert (source / manifest).is_file()


def test_installs_antigravity_plugin(tmp_path):
    proc, dest, log = _run(tmp_path, "antigravity", ["agy"])
    assert proc.returncode == 0, proc.stderr
    assert (dest / "plugin.json").is_file() and (dest / "hooks.json").is_file()
    assert log.read_text().split("\n")[0] == f"agy plugin install {dest}"
    assert str(dest) in proc.stdout


def test_installs_openclaw_plugin_and_replaces_old_copy(tmp_path):
    dest = tmp_path / "home" / ".config" / "swb" / "plugins" / "openclaw"
    dest.mkdir(parents=True)
    (dest / "stale.txt").write_text("old")
    proc, dest, log = _run(tmp_path, "openclaw", ["npm", "openclaw"])
    assert proc.returncode == 0, proc.stderr
    assert (dest / "openclaw.plugin.json").is_file() and (dest / "index.ts").is_file()
    assert not (dest / "stale.txt").exists() and not (dest / "node_modules").exists()
    assert log.read_text().splitlines() == [
        f"npm ci --omit=dev --prefix {dest}",
        f"openclaw plugins install --link --force --accept-capabilities {dest}",
    ]


def test_missing_tool_names_the_next_step(tmp_path):
    proc, _, _ = _run(tmp_path, "antigravity", [])
    assert proc.returncode == 1
    assert "Install agy and run swb hook antigravity --install-plugin again." in proc.stderr


def test_failing_tool_stops_the_install(tmp_path):
    proc, _, log = _run(tmp_path, "openclaw", ["npm", "openclaw"], code=3)
    assert proc.returncode == 1
    assert log.read_text().splitlines() == [f"npm ci --omit=dev --prefix {tmp_path}/home/.config/swb/plugins/openclaw"]
