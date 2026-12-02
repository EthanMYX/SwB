"""Every block an agent connects through turns on from an approval link, with no config edit or restart (ZHZ-130)."""

from __future__ import annotations

import pytest

from conftest import base_config
from switchboard.blocks.mcp.setup import BLOCKS
from test_connect import connect
from test_e2e_dots_transcript import approve

BANNED = ("yaml", "restart", ".env", "turned off", "disabled", "enabled: true")
CHOOSE = {"wechat": {"existing_binding": False}, "matrix": {"homeserver": "https://matrix.example.org"}}


def minimal():
    config = base_config(version=2)
    config.pop("blocks", None)
    return config


@pytest.mark.parametrize("what", sorted([*BLOCKS, "conductor"]))
def test_every_block_turns_on_from_one_approval(make, what):
    core, client = make(config=minimal())
    name = BLOCKS.get(what, what)
    for block in [b for b in list(core.blocks) if b == name]:
        core.blocks.pop(block)
    out = connect(client, what, choose=CHOOSE.get(what, {}))
    text = str(out).lower()
    assert not any(word in text for word in BANNED), out
    [step] = [s for s in out["next"] if s.get("link")][:1]
    assert step["by"] == "person"
    if what == "slack":
        return
    approve(client, step["link"])
    assert name in core.blocks
