from __future__ import annotations

import hashlib
import os
import signal
import socket
import sqlite3
import subprocess
import sys
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock
from zipfile import ZipFile

import pytest

from switchboard import __main__, cli, cli_supervisor as supervisor
from switchboard.config import INSTANCE_DB, Instance

pytestmark = pytest.mark.skipif(os.name != "posix", reason="The local supervisor uses POSIX process controls")


def make_wheel(root: Path, *, metadata: str = "", entries: dict[str, str] | None = None) -> supervisor.Release:
    version = "1.2.3"
    archive = root / f"swb_one-{version}-py3-none-any.whl"
    with ZipFile(archive, "w") as wheel:
        wheel.writestr("switchboard/__init__.py", "raise AssertionError('staging executed the wheel')")
        wheel.writestr("switchboard/static/example.txt", "application data")
        wheel.writestr(f"swb_one-{version}.dist-info/METADATA",
                       f"Name: swb.one\nVersion: {version}\nRequires-Python: >=3.12\n{metadata}")
        wheel.writestr(f"swb_one-{version}.dist-info/WHEEL",
                       "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n")
        for name, content in (entries or {}).items():
            wheel.writestr(name, content)
    return supervisor.Release(version, str(archive), hashlib.sha256(archive.read_bytes()).hexdigest())


@pytest.mark.parametrize("tool", ["uvx", "uv-tool", "pipx", "venv"])
def test_only_supervises_installed_tool_prefixes(tmp_path, monkeypatch, tool):
    prefix = tmp_path / "custom-cache" / "archive-v0" / "test" if tool == "uvx" else tmp_path / "test"
    prefix.mkdir(parents=True)
    (prefix / "pyvenv.cfg").write_text("uv = 0.13.4\n")
    if tool == "pipx":
        (prefix / "pipx_metadata.json").write_text("{}")
    if tool == "uv-tool":
        (prefix / "uv-receipt.toml").write_text("")
    monkeypatch.setattr(supervisor, "installed_version", lambda: "1.0.0")
    monkeypatch.setattr(supervisor, "__file__", str(prefix / "switchboard" / "cli_supervisor.py"))
    monkeypatch.setattr(sys, "prefix", str(prefix))
    monkeypatch.setattr(sys, "base_prefix", str(tmp_path))

    env = {"UV": "/fake/uv"}
    assert supervisor.installed_tool(env, "127.0.0.1") is (tool != "venv")
    assert not supervisor.installed_tool({**env, "SWB_UPDATE_SUPERVISOR": "0"}, "127.0.0.1")
    assert supervisor.installed_tool({**env, "SWB_UPDATE_SUPERVISOR": "0"}, "127.0.0.1", recovering=True) is (tool != "venv")
    assert not supervisor.installed_tool({**env, "SWB_DEPLOY_PLATFORM": "fly"}, "127.0.0.1")
    assert not supervisor.installed_tool(env, "192.0.2.12")
    monkeypatch.setattr(supervisor, "__file__", str(tmp_path / "editable" / "supervisor.py"))
    assert not supervisor.installed_tool(env, "127.0.0.1")


def test_up_and_serve_pass_instance_options_to_supervisor(tmp_path, monkeypatch):
    calls = []
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))
    monkeypatch.setattr(supervisor, "installed_tool", lambda *_, **__: True)
    monkeypatch.setattr(supervisor, "supervise", lambda launch, listener=None: calls.append((launch, listener)))
    monkeypatch.setenv("PORT", "18872")
    key = "fixture-only-synthetic-owner-key"
    (tmp_path / ".env").write_text(f"SWB_KEY_OWNER={key}\n")

    cli.main(["up", "--dir", str(tmp_path), "--public-url", "https://example.test"])
    __main__.main(["serve", "--dir", str(tmp_path), "--host", "::1"])

    up, serve = [call[0] for call in calls]
    assert up.instance == serve.instance == Instance(tmp_path, explicit=True)
    assert up.announce and up.announce_login and up.tunnel_url == "https://example.test"
    assert up.port == serve.port == 18872
    assert serve.env["SWB_KEY_OWNER"] == key
    assert not serve.announce and serve.host == "::1"


def test_stage_verifies_wheel_without_importing_or_installing(tmp_path):
    release = make_wheel(tmp_path, metadata="Requires-Dist: packaging>=1\n")
    with supervisor._stage(tmp_path, release) as site:
        assert (site / "switchboard/static/example.txt").read_text() == "application data"
        assert os.stat(site.parent).st_mode & 0o777 == 0o700
        assert not (site.parent / Path(release.wheel).name).exists()
    assert not site.exists()


@pytest.mark.parametrize(("requirements", "reason"), [
    ("Requires-Dist: packaging>=10000\n", "incompatible_dependencies"),
    ("Requires-Dist: packaging[unknown_extra]\n", "incompatible_dependencies"),
    ("Requires-Dist: packaging @ https://example.test/pkg.whl\n", "incompatible_dependencies"),
    ("Requires-Dist: malformed???\n", "invalid_wheel"),
])
def test_stage_fails_closed_when_installed_requirements_do_not_match(tmp_path, requirements, reason):
    release = make_wheel(tmp_path, metadata=requirements)
    with pytest.raises(supervisor.UpdateError, match=reason), supervisor._stage(tmp_path, release):
        pytest.fail("Unexpected stage")


def test_stage_requires_hash_and_package_only_layout(tmp_path):
    release = make_wheel(tmp_path, entries={"switchboard/../unexpected.py": ""})
    with pytest.raises(supervisor.UpdateError, match="wheel_hash_mismatch"), supervisor._stage(
            tmp_path, replace(release, sha256="0" * 64)):
        pytest.fail("Unexpected stage")
    with pytest.raises(supervisor.UpdateError, match="invalid_wheel_layout"), supervisor._stage(tmp_path, release):
        pytest.fail("Unexpected stage")
    with pytest.raises(supervisor.UpdateError, match="invalid_wheel_path"), supervisor._stage(
            tmp_path, replace(release, wheel="relative.whl")):
        pytest.fail("Unexpected stage")


def create_state(db: Path, config: Path) -> None:
    config.write_text("version: 2\n")
    config.chmod(0o640)
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.execute("CREATE TABLE audit (outcome TEXT)")
        conn.execute("INSERT INTO audit VALUES ('started')")


def migrate_state(db: Path, config: Path) -> None:
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.execute("UPDATE audit SET outcome = 'changed'")
        conn.execute("CREATE TABLE migrated (anything TEXT)")
    config.write_text("version: 3\n")


def assert_restored(db: Path, config: Path) -> None:
    with closing(sqlite3.connect(db)) as conn:
        assert conn.execute("SELECT * FROM audit").fetchall() == [("started",)]
        assert conn.execute("SELECT name FROM sqlite_master WHERE name = 'migrated'").fetchall() == []
    assert config.read_text() == "version: 2\n"
    assert config.stat().st_mode & 0o777 == 0o640


def test_snapshot_restores_wal_data_and_config_and_removes_new_files(tmp_path):
    root = tmp_path / ".updates"
    root.mkdir()
    db, config, overlay = tmp_path / INSTANCE_DB, tmp_path / "switchboard.yaml", tmp_path / "local.yaml"
    create_state(db, config)
    with closing(sqlite3.connect(db)) as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        with connection:
            connection.execute("INSERT INTO audit VALUES ('wal-only')")
        assert Path(f"{db}-wal").stat().st_size > 0
        snapshot = supervisor._snapshot(root, ((db, True), (config, False), (overlay, False)))

    migrate_state(db, config)
    overlay.write_text("new config")
    Path(f"{db}-wal").write_bytes(b"stale WAL")
    supervisor._restore(root, snapshot)

    with closing(sqlite3.connect(db)) as conn:
        assert conn.execute("SELECT * FROM audit").fetchall() == [("started",), ("wal-only",)]
    config_backup = root / snapshot["backup"] / "1"
    assert config.read_bytes() == config_backup.read_bytes() == b"version: 2\n"
    assert config_backup.stat().st_mode & 0o777 == 0o600
    assert not overlay.exists()


@pytest.fixture
def managed(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))
    data = tmp_path / "data"
    root = data / ".updates"
    root.mkdir(parents=True, mode=0o700)
    selected = Instance(tmp_path, explicit=True)
    env = {"SWB_CONFIG": str(tmp_path / cli.CONFIG)}
    config = Path(env["SWB_CONFIG"])
    config.parent.mkdir()
    db = data / INSTANCE_DB
    create_state(db, config)
    with socket.create_server(("127.0.0.1", 0)) as listener:
        launch = supervisor.Launch("127.0.0.1", listener.getsockname()[1], env, selected, None, False, False)
        with (root / "supervisor.lock").open("wb") as lock:
            manager = supervisor.Supervisor(launch, root, listener, lock.fileno(), "1.2.2")
            try:
                yield manager, db, config
            finally:
                manager._stop()
                manager.stage.close()


def test_rollback_restores_encryption_keys_deleted_or_rotated_by_candidate(managed):
    manager, db, _ = managed
    keys = {
        db.parent / "block-secrets-key": b"test-only-block-key",
        db.parent / "claim-key": b"test-only-claim-key",
        db.parent / "mcp-events.key": b"test-only-events-key",
    }
    for path, original in keys.items():
        path.write_bytes(original)
        path.chmod(0o600)
    snapshot = supervisor._snapshot(manager.root, supervisor._instance_files(
        db.parent, manager.launch.env, manager.launch.instance))

    (db.parent / "claim-key").unlink()
    (db.parent / "block-secrets-key").write_bytes(b"candidate-replacement")
    (db.parent / "mcp-events.key").unlink()
    supervisor._restore(manager.root, snapshot)

    for path, original in keys.items():
        assert path.read_bytes() == original
        assert path.stat().st_mode & 0o777 == 0o600


@pytest.mark.parametrize("candidate_healthy", [False, True])
def test_update_restores_failed_migration_or_persists_healthy_release(managed, monkeypatch, candidate_healthy):
    manager, db, config = managed
    release = make_wheel(manager.root)
    supervisor._write_json(manager.request, release.json())
    calls = []

    def stop():
        calls.append("stopped")
        return True

    def spawn(site, *, candidate=None):
        calls.append(candidate or "previous")
        if site is not None:
            assert calls[0] == "stopped"
            assert manager.transaction.exists()
            migrate_state(db, config)
        else:
            assert_restored(db, config)
            assert supervisor._json(manager.result)["outcome"] == "rolled_back"
            assert not manager.transaction.exists()

    with monkeypatch.context() as mock:
        mock.setattr(manager, "_stop", stop)
        mock.setattr(manager, "_spawn", spawn)
        mock.setattr(manager, "child", Mock(poll=Mock(return_value=None)))
        mock.setattr(manager, "_healthy", lambda version, _: candidate_healthy if version == release.version else True)
        manager._update(release)

    assert not manager.transaction.exists()
    assert manager.request.exists()
    outcome = supervisor._json(manager.result)
    assert outcome["version"] == release.version
    if candidate_healthy:
        assert outcome["outcome"] == "applied"
        assert calls == ["stopped", release.version]
        assert supervisor._json(manager.active) == release.json()
        assert manager.site.is_dir()
        with closing(sqlite3.connect(db)) as conn:
            assert conn.execute("SELECT * FROM audit").fetchall() == [("changed",)]
    else:
        assert outcome["outcome"] == "rolled_back"
        assert calls == ["stopped", release.version, "stopped", "previous"]
        assert not manager.active.exists()
        assert_restored(db, config)


@pytest.mark.parametrize("phase", ["prepared", "committed"])
def test_restart_recovery_handles_interrupted_swap(managed, monkeypatch, phase):
    manager, db, config = managed
    release = make_wheel(manager.root)
    snapshot = supervisor._snapshot(manager.root, ((db, True), (config, False)))
    supervisor._write_json(manager.request, release.json())
    supervisor._write_json(manager.transaction, {"phase": phase, "release": release.json(), "snapshot": snapshot})
    migrate_state(db, config)

    def stop_on_launch(site, *, first=False):
        assert first
        assert not manager.transaction.exists()
        assert (site is not None) is (phase == "committed")
        assert supervisor._json(manager.result)["outcome"] == ("applied" if site else "rolled_back")
        manager.stopping = True

    monkeypatch.setattr(manager, "_spawn", stop_on_launch)
    assert manager.run() == 0
    if phase == "prepared":
        assert_restored(db, config)
    else:
        assert config.read_text() == "version: 3\n"


def test_tampered_active_wheel_fails_closed_before_starting_previous_code(managed, monkeypatch):
    manager, db, config = managed
    release = make_wheel(manager.root)
    supervisor._write_json(manager.active, release.json())
    Path(release.wheel).write_bytes(b"changed after approval")
    monkeypatch.setattr(manager, "_spawn", lambda *_, **__: pytest.fail("Unexpected worker launch"))

    with pytest.raises(supervisor.UpdateError, match="wheel_hash_mismatch"):
        manager.run()
    assert_restored(db, config)


def test_up_recovers_interrupted_transaction_before_parsing_broken_configuration(managed, monkeypatch):
    manager, db, config = managed
    base = manager.launch.instance.base
    dotenv = base / ".env"
    dotenv.write_text("PORT=18873\n")
    release = make_wheel(manager.root)
    snapshot = supervisor._snapshot(manager.root, ((db, True), (config, False), (dotenv, False)))
    supervisor._write_json(manager.request, release.json())
    supervisor._write_json(manager.transaction, {"phase": "prepared", "release": release.json(), "snapshot": snapshot})
    locator = supervisor._locator(manager.launch.instance, manager.root)
    locator.parent.mkdir(mode=0o700, parents=True)
    supervisor._write_json(locator, {"root": str(manager.root)})
    migrate_state(db, config)
    config.write_text("data_dir: [")
    dotenv.write_text("malformed dotenv")

    monkeypatch.setattr(supervisor, "installed_tool", lambda *_, **__: True)
    monkeypatch.setattr(supervisor, "supervise", lambda *_: assert_restored(db, config))
    cli.main(["up", "--dir", str(base)])

    assert supervisor._json(manager.result)["reason"] == "interrupted"
    assert dotenv.read_text() == "PORT=18873\n"
    assert not locator.exists()


_FAKE_WORKER = """
import json, os, socket, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        assert self.path == "/healthz"
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps({
            "status": "degraded",
            "version": os.environ["SWB_UPDATE_CANDIDATE"],
            "supervised": os.environ["SWB_UPDATE_SUPERVISED"],
        }).encode())
server = HTTPServer(("127.0.0.1", 0), Handler, bind_and_activate=False)
server.socket.close()
server.socket = socket.socket(fileno=int(sys.argv[3]))
server.serve_forever()
"""


def test_probes_exact_version_over_the_inherited_socket(managed, monkeypatch):
    manager, _, _ = managed
    monkeypatch.setattr(supervisor, "_WORKER", _FAKE_WORKER)
    manager._spawn(None, candidate="1.2.3")
    assert manager._healthy("1.2.3", 5)
    assert not manager._healthy("1.2.4", 0)
    child = manager.child
    assert manager._stop()
    assert child.returncode == -signal.SIGTERM


def test_parent_starts_actual_worker_with_isolated_flags(managed, monkeypatch):
    manager, _, _ = managed
    objects = []

    def popen(args, **kwargs):
        objects.append((args, kwargs))
        raise OSError

    monkeypatch.setattr(subprocess, "Popen", popen)
    with pytest.raises(OSError):
        manager._spawn(Path("/verified/site"), candidate="1.2.3")
    args, kwargs = objects[0]
    assert args[:5] == [sys.executable, "-I", "-c", supervisor._WORKER, "/verified/site"]
    assert kwargs["env"]["SWB_UPDATE_CANDIDATE"] == "1.2.3"
    assert kwargs["env"]["SWB_UPDATE_SUPERVISED"] == "1"
    assert kwargs["start_new_session"] is True
    assert manager.keepalive is None
