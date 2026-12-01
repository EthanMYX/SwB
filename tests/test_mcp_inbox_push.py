from __future__ import annotations

import json

from mcp.server.subscriptions import ResourceUpdated

from conftest import SECOND_KEY, arpc, eventually, principal


async def read(client, uri, token=SECOND_KEY):
    response = await arpc(client, token, "resources/read", {"uri": uri})
    assert response.status_code == 200, response.text
    return response.json()


async def test_inbox_resource_names_a_private_uri_for_the_caller(amake):
    core, client = await amake()
    push = core.blocks["mcp"].push
    me = json.loads((await read(client, "swb://inbox/me"))["result"]["contents"][0]["text"])
    assert me == {"uri": push.uri("second"), "mailbox": "second", "next": "Call inbox to read new messages."}
    assert me["uri"] != push.uri("capy")
    again = json.loads((await read(client, me["uri"]))["result"]["contents"][0]["text"])
    assert again["uri"] == me["uri"]
    assert "error" in await read(client, push.uri("capy"))


async def test_new_mail_publishes_resource_updated_for_that_mailbox(amake):
    core, _ = await amake()
    push = core.blocks["mcp"].push
    assert core.blocks["mcp"].mcp._subscriptions is push.bus
    events = []
    push.bus.subscribe(events.append)
    await core.agent_send(principal("capy"), to="second", text="private inbox body")
    await eventually(lambda: ResourceUpdated(uri=push.uri("second")) in events)
    assert all(isinstance(event, ResourceUpdated) for event in events)
    events.clear()
    push.item_added("second", 1, "h_1", "message", {"from": {"agent": "second"}}, 0.0)
    assert not push._tasks and not events
