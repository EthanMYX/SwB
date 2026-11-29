from conftest import Clock, default_env

from switchboard.core import Switchboard


def test_owner_notice_is_sent_once_until_cleared(tmp_path, monkeypatch):
    path = tmp_path / "switchboard.yaml"
    path.write_text("version: 2\nblocks:\n  mcp: {}\n", encoding="utf-8")
    core = Switchboard(path, tmp_path / "data", env=default_env(), clock=Clock(), slack_options={"connect": False})
    core.routes.set(destination="agent", agent="owner", project=None, target={"agent": "assistant"}, defaults=None,
                    allow_override=True, note="", by="owner")
    scheduled = []
    monkeypatch.setattr(core.owner_delivery, "schedule", scheduled.append)

    assert core.owner_notice("delivery:h_1", "A message waits for agent claude.", "Run swb routine wake h_1.")
    assert not core.owner_notice("delivery:h_1", "A message waits for agent claude.", "Run swb routine wake h_1.")
    assert [n["key"] for n in core.owner_notices()] == ["delivery:h_1"]
    assert scheduled == [core.owner_notices()[0]["handle"]]
    assert "A message waits for agent claude." in core.status()["problems"]
    rows = core.store.q("SELECT owner, data FROM inbox WHERE destination = 'mailbox'")
    assert [r["owner"] for r in rows] == ["assistant"]

    core.owner_notice_clear("delivery:h_1")
    assert core.owner_notices() == []
    assert core.owner_notice("delivery:h_1", "A message waits for agent claude.", "Run swb routine wake h_1.")
    assert len(core.store.q("SELECT 1 FROM inbox WHERE destination = 'mailbox'")) == 2
    assert len(scheduled) == 2 and scheduled[-1] == core.owner_notices()[0]["handle"]
