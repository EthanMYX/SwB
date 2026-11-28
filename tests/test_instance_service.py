import subprocess
import sys
from pathlib import Path

import pytest

from switchboard import cli, cli_up, instance_service, service


@pytest.fixture
def systemd(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(home / "config"))
    calls, running = [], set()

    def run(*args):
        calls.append(args)
        if args[0] == "journalctl":
            return subprocess.CompletedProcess(args, 0, "Service log fixture\n", "")
        assert args[:2] == ("systemctl", "--user")
        command, name = args[2], args[-1]
        if command in ("enable", "start"):
            running.add(name)
        elif command in ("stop", "disable"):
            running.discard(name)
        code = 3 if command == "is-active" and name not in running else 0
        return subprocess.CompletedProcess(args, code, "", "")

    monkeypatch.setattr(service, "_run", run)
    return home / "config/systemd/user", calls, running


def test_instance_service_linux_lifecycle(systemd, tmp_path, monkeypatch, capsys):
    directory, calls, running = systemd
    first, second = tmp_path / "instance one %n $PATH", tmp_path / "instance two"
    first.mkdir()
    second.mkdir()
    (first / ".env").write_text("SWB_KEY_OWNER=fixture-owner-key\n")

    def command(action, *options, base=first):
        cli.main(["service", action, "--dir", str(base), *options])

    command("install", "--tunnel", "cloudflare")
    [unit] = directory.glob("*.service")
    assert unit.name in running and "swb-instance-" in unit.name
    assert ("systemctl", "--user", "enable", "--now", unit.name) in calls
    definition = unit.read_text()
    assert '"-m" "switchboard.instance_service"' in definition and '"up" "--dir"' in definition
    assert "instance one %%n $$PATH" in definition
    assert '"--tunnel" "cloudflare"' in definition and "fixture-owner-key" not in definition
    assert "WantedBy=default.target" in definition
    mtime = unit.stat().st_mtime_ns
    command("install", "--tunnel", "cloudflare")
    assert unit.stat().st_mtime_ns == mtime
    command("install", "--tunnel", "tailscale")
    assert '"--tunnel" "tailscale"' in unit.read_text()
    assert ("systemctl", "--user", "stop", unit.name) in calls
    command("install", base=second)
    assert len(running) == 2 and len(list(directory.glob("*.service"))) == 2

    command("status")
    assert capsys.readouterr().out.endswith("Service installed\nService running\n")
    command("stop")
    assert unit.name not in running and len(running) == 1
    command("start")
    assert unit.name in running
    command("logs")
    assert "Service log fixture" in capsys.readouterr().out
    assert ("journalctl", "--user", "--unit", unit.name, "--no-pager", "--lines", "100", "--output", "cat") in calls
    command("uninstall")
    assert not unit.exists() and len(running) == 1 and (first / ".env").is_file()
    command("status")
    assert capsys.readouterr().out.endswith("Service absent\nService stopped\n")


def test_ephemeral_interpreter_is_refused_before_install(systemd, tmp_path, monkeypatch, capsys):
    directory, calls, running = systemd
    monkeypatch.setattr(sys, "prefix", str(tmp_path / "uv" / "archive-v0" / "ephemeral"))
    with pytest.raises(SystemExit) as exited:
        cli.main(["service", "install", "--dir", str(tmp_path)])
    assert exited.value.code == 1
    assert "uv tool install swb.one" in capsys.readouterr().err
    assert not directory.exists() and not calls and not running


@pytest.mark.parametrize("explicit", [True, False])
def test_service_runner_uses_instance_dotenv_and_skips_login_link(tmp_path, monkeypatch, explicit):
    original = Path.cwd()
    monkeypatch.chdir(original)
    args = ["up", "--tunnel", "tailscale"]
    if explicit:
        args.extend(("--dir", str(tmp_path)))
    monkeypatch.setattr(sys, "argv", ["switchboard.instance_service", str(tmp_path), *args])
    (tmp_path / ".env").write_text("SWB_KEY_OWNER=fixture-owner-key\n")
    calls = []
    monkeypatch.setattr(cli_up, "run", lambda *args, **kwargs: calls.append((Path.cwd(), args, kwargs)))
    instance_service.main()
    path = tmp_path.resolve()
    assert calls == [(path, (path, {"SWB_KEY_OWNER": "fixture-owner-key"}, "tailscale"),
                      {"host": None, "instance": explicit, "public_url": None, "announce_login": False})]
