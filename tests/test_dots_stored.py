import sqlite3

from conftest import base_config, principal
from switchboard.blocks import Call


async def make(amake, **dots):
    core, _ = await amake(config=base_config(version=2, blocks={"mcp": {}, "dots": {"delivery": "mailbox", **dots}}))
    return core, core.blocks["dots"]


async def test_connect_offers_the_caller_and_stores_the_dot_without_restart(amake):
    core, block = await make(amake)
    me = principal("chatgpt")
    first = await block.connect_steps("dots", me, None, None)
    [pick] = [c for c in first["candidates"] if c["caller"]]
    assert pick["mailbox"] == "chatgpt"
    assert first["next"][0]["by"] == "person" and first["next"][0]["do"].startswith("Approve")
    args = first["next"][1]["call"]["arguments"]
    out = await block.connect_steps("dots", me, None, args["choose"])
    assert out["done"] and out["target"] == f"dots:dot:{pick['dot']}"
    [target] = await block.targets()
    assert target["source"] == "stored" and pick["dot"] in target["slugs"]
    sent = await block.send(Call(principal("claude"), core, block.name, "send"), task="Fixture test", target=pick["dot"])
    assert sent["mode"] == "mailbox" and sent["dot"] == pick["dot"]
    items = core.inbox.read(owner="chatgpt", since=0)["items"]
    assert any("Fixture test" in (i.get("text") or "") for i in items)


async def test_config_dots_still_work_beside_stored_dots(amake):
    core, block = await make(amake, dots={"home": {"name": "Home", "mailbox": "chatgpt"}})
    await block.connect_steps("dots", principal("chatgpt"), None, {"dot": "work", "mailbox": "claude"})
    rows = {t["slugs"][0]: t["source"] for t in await block.targets()}
    assert rows == {"home": "config", "work": "stored"}


async def test_stored_dots_work_in_slack_delivery(amake):
    core, _ = await amake(config=base_config(version=2, blocks={"mcp": {}, "dots": {"workspace": "test"}}))
    block = core.blocks["dots"]
    await block.connect_steps("dots", principal("chatgpt"), None, {"dot": "mine"})
    sent = await block.send(Call(principal("claude"), core, block.name, "send"), task="Hello", target="mine")
    assert sent["mode"] == "mailbox"


async def test_old_database_gains_the_stored_dot_table(amake, tmp_path):
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE dots (workspace TEXT NOT NULL, user_id TEXT NOT NULL, bot_id TEXT, name TEXT NOT NULL, real_name TEXT, "
                "app_id TEXT, slug TEXT NOT NULL, seen_at REAL NOT NULL, PRIMARY KEY (workspace, user_id))")
    con.commit()
    con.close()
    core, block = await make(amake)
    block.core.store.x("SELECT 1 FROM dot_targets")
    assert {r["name"] for r in core.store.q("PRAGMA table_info(dot_targets)")} >= {"slug", "name", "mailbox", "created_by"}
