from pathlib import Path

from switchboard import config
from switchboard.config import Instance, config_path
from switchboard.env import env_value


def test_instance_legacy_config(tmp_path):
    (tmp_path / "config").mkdir()
    (tmp_path / "config/switchboard.yaml").write_text("{}")
    assert config_path(None, {}, instance=Instance(tmp_path)) == tmp_path / "config/switchboard.yaml"
    (tmp_path / "config/swb.yaml").write_text("{}")
    assert config_path(None, {}, instance=Instance(tmp_path)) == tmp_path / "config/swb.yaml"


def test_new_config_path_wins(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "config").mkdir()
    (tmp_path / "config/swb.yaml").write_text("{}")
    (tmp_path / "config/switchboard.yaml").write_text("{}")
    assert config_path(None, {}) == Path("config/swb.yaml")


def test_old_config_path_falls_back_with_notice(tmp_path, monkeypatch, caplog):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(config, "CONFIG_PATHS", tuple(p for p in config.CONFIG_PATHS if not p.is_absolute()))
    (tmp_path / "config").mkdir()
    (tmp_path / "config/switchboard.yaml").write_text("{}")
    with caplog.at_level("INFO", logger="switchboard"):
        assert config_path(None, {}) == Path("config/switchboard.yaml")
    assert "Rename config/switchboard.yaml to config/swb.yaml." in caplog.text


def test_env_config_beats_files(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert config_path(None, {"SWITCHBOARD_CONFIG": "/x.yaml"}) == Path("/x.yaml")
    assert config_path(None, {"SWB_CONFIG": "/y.yaml", "SWITCHBOARD_CONFIG": "/x.yaml"}) == Path("/y.yaml")


def test_env_prefix_fallback():
    assert env_value({"SWITCHBOARD_PORT": "1"}, "SWB_PORT") == "1"
    assert env_value({"SWB_PORT": "2", "SWITCHBOARD_PORT": "1"}, "SWB_PORT") == "2"
