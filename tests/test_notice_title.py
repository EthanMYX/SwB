import json
import re
from pathlib import Path

from conftest import Clock, default_env

from switchboard.companion import DEVICE_PROBLEMS
from switchboard.core import Switchboard
from switchboard.notice_title import NoticeTitle

ROOT = Path(__file__).resolve().parents[1]
CATALOG = json.loads((ROOT / "web/src/i18n/messages/en.json").read_text(encoding="utf-8"))


def test_every_notice_title_names_a_console_message():
    used = {match.group(1) for path in (ROOT / "src/switchboard").rglob("*.py")
            for match in re.finditer(r'NoticeTitle\("([A-Za-z]+)",', path.read_text(encoding="utf-8"))}
    used |= {"reply" + disposition.capitalize() for disposition in ("withheld", "failed")}
    used |= {"device" + problem.title().replace("_", "") for problem in DEVICE_PROBLEMS}
    assert used
    assert {f"server.inbox.title.notice.{name}" for name in used} <= CATALOG.keys()


def test_owner_notice_stores_the_title_key_with_the_english_subject(tmp_path):
    path = tmp_path / "switchboard.yaml"
    path.write_text("version: 2\nblocks:\n  mcp: {}\n", encoding="utf-8")
    core = Switchboard(path, tmp_path / "data", env=default_env(), clock=Clock(), slack_options={"connect": False})
    core.routes.set(destination="agent", agent="owner", project=None, target={"agent": "assistant"}, defaults=None,
                    allow_override=True, note="", by="owner")

    assert core.owner_notice("worker:demo", NoticeTitle("workerStopped", "demo stopped.", name="demo"), "Worker demo stopped.")
    assert core.owner_notice("plain:demo", "Plain subject", "Plain text")
    rows = {row["handle"]: row for row in core.store.q("SELECT handle, title, meta FROM handles WHERE json_extract(meta, '$.notice') IS NOT NULL")}
    metas = {json.loads(row["meta"])["notice"]: (row["title"], json.loads(row["meta"])) for row in rows.values()}
    title, meta = metas["worker:demo"]
    assert title == "demo stopped."
    assert (meta["display_title_key"], meta["display_title_args"]) == ("server.inbox.title.notice.workerStopped", {"name": "demo"})
    assert "display_title_key" not in metas["plain:demo"][1]
