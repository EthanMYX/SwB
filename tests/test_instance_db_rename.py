import json
import logging
import shutil
import sqlite3
from contextlib import closing

from switchboard import backup
from switchboard.backup import restore_data_dir, snapshot_data_dir
from switchboard.config import INSTANCE_DB, LEGACY_INSTANCE_DB, migrate_instance_db
from switchboard.store import Store


def _names(path):
    with closing(sqlite3.connect(path)) as db:
        return [row[0] for row in db.execute("SELECT name FROM projects ORDER BY name")]


def _legacy_data(tmp_path):
    live, data = tmp_path / "live", tmp_path / "data"
    store = Store(live / LEGACY_INSTANCE_DB)
    try:
        for name in ("Alpha", "Beta"):
            store.x("INSERT INTO projects(slug, name, created_at, updated_at) VALUES (?, ?, 1, 1)", (name.lower(), name))
        assert (live / f"{LEGACY_INSTANCE_DB}-wal").stat().st_size > 0
        shutil.copytree(live, data)
    finally:
        store.close()
    return data


def test_boot_renames_legacy_database_with_backup_and_sidecars(tmp_path, caplog):
    data = _legacy_data(tmp_path)
    with caplog.at_level(logging.INFO, logger="switchboard"):
        assert migrate_instance_db(data) == data / INSTANCE_DB
    assert "Renamed switchboard.db to swb.db." in caplog.messages
    assert not any(data.glob(f"{LEGACY_INSTANCE_DB}-*"))
    assert (data / LEGACY_INSTANCE_DB).is_symlink() and (data / LEGACY_INSTANCE_DB).readlink().as_posix() == INSTANCE_DB
    assert _names(data / INSTANCE_DB) == ["Alpha", "Beta"]
    [saved] = data.glob(f"{LEGACY_INSTANCE_DB}.pre-swb-*")
    assert saved.stat().st_mode & 0o777 == 0o600
    assert _names(saved) == ["Alpha", "Beta"]
    store = Store(data / INSTANCE_DB)
    store.close()
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="switchboard"):
        assert migrate_instance_db(data) == data / INSTANCE_DB
    assert not caplog.messages
    assert len(list(data.glob(f"{LEGACY_INSTANCE_DB}.pre-swb-*"))) == 1
    assert _names(data / INSTANCE_DB) == ["Alpha", "Beta"]


def test_rollback_image_opens_the_same_data_through_the_old_name(tmp_path):
    data = _legacy_data(tmp_path)
    migrate_instance_db(data)
    store = Store(data / INSTANCE_DB)
    try:
        store.x("INSERT INTO projects(slug, name, created_at, updated_at) VALUES ('gamma', 'Gamma', 1, 1)")
        assert _names(data / LEGACY_INSTANCE_DB) == ["Alpha", "Beta", "Gamma"]
    finally:
        store.close()
    old = Store(data / LEGACY_INSTANCE_DB)
    try:
        old.x("INSERT INTO projects(slug, name, created_at, updated_at) VALUES ('delta', 'Delta', 1, 1)")
        assert not any(data.glob(f"{LEGACY_INSTANCE_DB}-*"))
    finally:
        old.close()
    assert _names(data / INSTANCE_DB) == ["Alpha", "Beta", "Delta", "Gamma"]
    assert migrate_instance_db(data) == data / INSTANCE_DB and (data / LEGACY_INSTANCE_DB).is_symlink()


def test_boot_keeps_existing_swb_database(tmp_path):
    Store(tmp_path / INSTANCE_DB).close()
    (tmp_path / LEGACY_INSTANCE_DB).write_bytes(b"old")
    assert migrate_instance_db(tmp_path) == tmp_path / INSTANCE_DB
    assert (tmp_path / LEGACY_INSTANCE_DB).read_bytes() == b"old"
    assert not any(tmp_path.glob("*.pre-swb-*"))


def test_restore_of_legacy_snapshot_installs_swb_database(tmp_path):
    data = _legacy_data(tmp_path)
    snapshot = snapshot_data_dir(data, tmp_path / "snapshot")
    (snapshot / INSTANCE_DB).rename(snapshot / LEGACY_INSTANCE_DB)
    manifest = json.loads((snapshot / backup.MANIFEST).read_text())
    backup._write_manifest(snapshot, manifest["schema_generation"])
    assert LEGACY_INSTANCE_DB in json.loads((snapshot / backup.MANIFEST).read_text())["files"]
    target = tmp_path / "restored"
    (target).mkdir()
    (target / LEGACY_INSTANCE_DB).write_bytes(b"stale")
    restore_data_dir(snapshot, target)
    assert _names(target / INSTANCE_DB) == ["Alpha", "Beta"]
    assert (target / LEGACY_INSTANCE_DB).is_symlink() and _names(target / LEGACY_INSTANCE_DB) == ["Alpha", "Beta"]
