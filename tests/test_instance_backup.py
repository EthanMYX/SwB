import hashlib
import io
import json
import sqlite3
import stat
import tarfile
from contextlib import closing
from pathlib import Path

import pytest

from switchboard import __version__, backup, cli
from switchboard.backup import BackupError, backup_database, restore_data_dir, snapshot_data_dir
from switchboard.config import INSTANCE_DB
from switchboard.store import SCHEMA_GENERATION, Store


def _project(db, name):
    db.x("INSERT INTO projects(slug, name, created_at, updated_at) VALUES ('example', ?, 1, 1)", (name,))


def _name(path):
    with closing(sqlite3.connect(path)) as db:
        return db.execute("SELECT name FROM projects").fetchone()[0]


def test_backup_database_copies_live_wal_to_a_private_database(tmp_path):
    source, target = tmp_path / INSTANCE_DB, tmp_path / "backup.db"
    store = Store(source)
    try:
        _project(store, "In the WAL")
        assert source.with_name(source.name + "-wal").stat().st_size > 0
        assert backup_database(source, target) == target
        assert _name(target) == "In the WAL"
        assert stat.S_IMODE(target.stat().st_mode) == 0o600
        assert not target.with_name(target.name + "-wal").exists()
        with pytest.raises(FileExistsError):
            backup_database(source, target)
    finally:
        store.close()


def test_snapshot_and_restore_the_stopped_data_folder(tmp_path):
    data = tmp_path / "data"
    store = Store(data / INSTANCE_DB)
    slack = Store(data / "slack.db")
    try:
        _project(store, "Original")
        _project(slack, "Slack")
        for key in backup.KEY_FILES:
            (data / key).write_bytes(f"fake:{key}".encode())
        mirror = data / "memory-git/.git"
        mirror.mkdir(parents=True)
        (mirror / "HEAD").write_text("ref: refs/heads/main\n")
        (data / "memory-git-known_hosts").write_text("fake known host")
        (data / ".env").write_text("SWB_KEY_OWNER=fake")
        snapshot = tmp_path / "snapshot"
        assert snapshot_data_dir(data, snapshot) == snapshot
        assert stat.S_IMODE(snapshot.stat().st_mode) == 0o700
        manifest = json.loads((snapshot / "manifest.json").read_text())
        assert manifest["version"] == __version__
        assert manifest["schema_generation"] == SCHEMA_GENERATION
        assert manifest["files"] == {
            path: hashlib.sha256((snapshot / path).read_bytes()).hexdigest()
            for path in {INSTANCE_DB, "slack.db", *backup.KEY_FILES, "memory-git/.git/HEAD", "memory-git-known_hosts"}
        }
        store.x("UPDATE projects SET name = 'New'")
        (data / "claim-key").write_bytes(b"new fake key")
        (mirror / "stale").write_text("old")
    finally:
        store.close()
        slack.close()
    (data / f"{INSTANCE_DB}-wal").write_bytes(b"stale WAL")
    restore_data_dir(snapshot, data)
    assert not (data / f"{INSTANCE_DB}-wal").exists()
    assert _name(data / INSTANCE_DB) == "Original"
    assert _name(data / "slack.db") == "Slack"
    assert (data / "claim-key").read_bytes() == b"fake:claim-key"
    assert not (mirror / "stale").exists()


def test_restore_checks_each_file_before_it_replaces_any(tmp_path):
    data = tmp_path / "data"
    store = Store(data / INSTANCE_DB)
    _project(store, "Original")
    store.close()
    (data / "claim-key").write_bytes(b"fake original")
    snapshot = snapshot_data_dir(data, tmp_path / "snapshot")
    (snapshot / "claim-key").write_bytes(b"fake corrupt")
    with pytest.raises(BackupError, match="checksums"):
        restore_data_dir(snapshot, data)
    assert _name(data / INSTANCE_DB) == "Original"
    assert (data / "claim-key").read_bytes() == b"fake original"


def test_restore_rolls_back_prior_files_if_a_rename_fails(tmp_path, monkeypatch):
    data = tmp_path / "data"
    db = data / INSTANCE_DB
    store = Store(db)
    _project(store, "Backup")
    (data / "claim-key").write_bytes(b"fake backup")
    snapshot = snapshot_data_dir(data, tmp_path / "snapshot")
    store.x("UPDATE projects SET name = 'Original'")
    store.close()
    key = data / "claim-key"
    key.write_bytes(b"fake original")
    replace = backup.os.replace

    def fail_install(source, target):
        if Path(source).name.startswith("new-") and target == db:
            raise OSError("test rename failure")
        return replace(source, target)

    monkeypatch.setattr(backup.os, "replace", fail_install)
    with pytest.raises(OSError, match="test rename failure"):
        restore_data_dir(snapshot, data)
    assert key.read_bytes() == b"fake original"
    assert _name(db) == "Original"


@pytest.mark.parametrize("include_env", [False, True])
def test_cli_archive_and_restore_with_instance_dir(tmp_path, monkeypatch, capsys, include_env):
    base = tmp_path / "instance"
    data = base / "alternate-data"
    store = Store(data / INSTANCE_DB)
    _project(store, "Saved project")
    config = base / "config/switchboard.yaml"
    config.parent.mkdir()
    config.write_text(f"version: 2\ndata_dir: {data}\n")
    (base / ".env").write_text("SWB_KEY_OWNER=fake-backup-owner-key\n")
    archive = tmp_path / "backup.tar.gz"
    opts = ["--include-env"] if include_env else []
    try:
        cli.main(["backup", "--dir", str(base), "--out", str(archive), *opts])
    finally:
        store.close()
    assert stat.S_IMODE(archive.stat().st_mode) == 0o600
    with tarfile.open(archive, "r:gz") as tar:
        files = set(tar.getnames())
    assert {".env", "config/switchboard.yaml"} <= files if include_env else not {".env", "config/switchboard.yaml"} & files
    with pytest.raises(SystemExit) as refused:
        cli.main(["restore", str(archive), "--dir", str(base)])
    assert refused.value.code == 1
    assert "use --force" in capsys.readouterr().err
    target = tmp_path / "target"
    target_data = tmp_path / "assigned-data"
    monkeypatch.setenv("SWB_DATA_DIR", str(target_data))
    cli.main(["restore", str(archive), "--dir", str(target)])
    assert _name(target_data / INSTANCE_DB) == "Saved project"
    assert (target / ".env").is_file() == include_env
    assert (target / "config/switchboard.yaml").is_file() == include_env
    assert "fake-backup-owner-key" not in capsys.readouterr().out


def test_cli_archive_default_path_uses_deployment_data_dir(tmp_path, monkeypatch):
    data = tmp_path / "volume"
    Store(data / INSTANCE_DB).close()
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("SWB_DEFAULT_DATA_DIR", str(data))
    cli.main(["backup"])
    [archive] = (data / "backups").glob("*.tar.gz")
    assert stat.S_IMODE(archive.stat().st_mode) == 0o600


@pytest.mark.parametrize(("name", "version", "message"), [
    ("manifest.json", "999.0.0", "major version"),
    ("../outside", __version__, "regular SwB files"),
    ("/outside", __version__, "regular SwB files"),
])
def test_cli_refuses_newer_major_and_unsafe_archives(tmp_path, capsys, name, version, message):
    archive = tmp_path / "unsafe.tar.gz"
    manifest = json.dumps({"version": version, "schema_generation": 1, "files": {INSTANCE_DB: "test"}}).encode()
    with tarfile.open(archive, "w:gz") as tar:
        member = tarfile.TarInfo(name)
        member.size = len(manifest)
        tar.addfile(member, io.BytesIO(manifest))
    target = tmp_path / "target"
    with pytest.raises(SystemExit) as refused:
        cli.main(["restore", str(archive), "--dir", str(target)])
    assert refused.value.code == 1
    assert message in capsys.readouterr().err
    assert not target.exists()
