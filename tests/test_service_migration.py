from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from switchboard import service


def _service(tmp_path, monkeypatch, platform, calls, *, loaded=True):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)

    def run(*argv):
        calls.append(argv)
        code = 0 if loaded or argv[1] != "print" else 1
        return subprocess.CompletedProcess(argv, code, "", "")

    monkeypatch.setattr(service, "_run", run)
    return service.Service("swb-instance-abc", label="SwB", command="swb service", working_dir=None,
                           windows_task=tmp_path / "t.xml", windows_log=tmp_path / "t.log")


def test_linux_install_replaces_old_unit(tmp_path, monkeypatch, capsys):
    calls = []
    svc = _service(tmp_path, monkeypatch, "linux", calls)
    old = svc.file.with_name("switchboard-instance-abc.service")
    old.parent.mkdir(parents=True)
    old.write_text("[Unit]\n")
    svc.install(["/bin/true"])
    assert not old.exists() and svc.file.is_file()
    assert ("systemctl", "--user", "disable", "--now", "switchboard-instance-abc.service") in calls
    out = capsys.readouterr().out
    assert "Replaced the old switchboard-instance-abc.service service with swb-instance-abc.service." in out
    assert " \u00b7 " not in out


def test_linux_install_without_old_unit_prints_no_notice(tmp_path, monkeypatch, capsys):
    calls = []
    svc = _service(tmp_path, monkeypatch, "linux", calls)
    svc.install(["/bin/true"])
    assert "Replaced" not in capsys.readouterr().out
    assert not any("switchboard-instance-abc.service" in argv for argv in calls)


def test_darwin_install_unloads_old_plist(tmp_path, monkeypatch, capsys):
    calls = []
    svc = _service(tmp_path, monkeypatch, "darwin", calls, loaded=False)
    old = svc.file.with_name("one.switchboard.switchboard-instance-abc.plist")
    old.parent.mkdir(parents=True)
    old.write_bytes(b"x")
    monkeypatch.setattr(service, "_run", lambda *argv: calls.append(argv) or subprocess.CompletedProcess(
        argv, 0 if "one.switchboard" in " ".join(argv) or argv[1] == "bootstrap" else 1, "", ""))
    svc.install(["/bin/true"])
    assert not old.exists() and svc.file.is_file()
    assert ("/bin/launchctl", "bootout", f"gui/{os.getuid()}/one.switchboard.switchboard-instance-abc") in calls
    assert "Replaced the old one.switchboard.switchboard-instance-abc service" in capsys.readouterr().out


def test_darwin_logs_fall_back_to_old_log(tmp_path, monkeypatch, capsys):
    svc = _service(tmp_path, monkeypatch, "darwin", [])
    monkeypatch.setattr(service, "private_log", lambda path, read=False: os.open(path, os.O_RDONLY))
    svc.legacy_log.parent.mkdir(parents=True)
    svc.legacy_log.write_text("old line\n")
    svc.logs()
    assert capsys.readouterr().out.strip() == "old line"
    svc.log.parent.mkdir(parents=True)
    svc.log.write_text("new line\n")
    svc.logs()
    assert capsys.readouterr().out.strip() == "new line"
