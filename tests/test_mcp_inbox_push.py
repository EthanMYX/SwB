from __future__ import annotations

import asyncio
import json

import httpx
import uvicorn

from mcp.server.subscriptions import ResourceUpdated

from conftest import HEADERS, SECOND_KEY, arpc, envelope, eventually, principal, rpc_body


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


async def test_listen_stream_receives_resource_updated_over_http(amake):
    core, client = await amake()
    me = json.loads((await read(client, "swb://inbox/me"))["result"]["contents"][0]["text"])
    server = uvicorn.Server(uvicorn.Config(client._transport.app, host="127.0.0.1", port=0, lifespan="off", log_level="warning"))
    serving = asyncio.create_task(server.serve())
    await eventually(lambda: server.started)
    port = server.servers[0].sockets[0].getsockname()[1]
    headers = {**HEADERS, "Authorization": f"Bearer {SECOND_KEY}", "mcp-protocol-version": "2026-07-28",
               "mcp-method": "subscriptions/listen", "Host": "switchboard.example.test"}
    body = rpc_body("subscriptions/listen", {"_meta": envelope(), "notifications": {"resourceSubscriptions": [me["uri"]]}})
    seen = []
    try:
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", timeout=10) as live:
            async with live.stream("POST", "/mcp", headers=headers, content=body) as response:
                assert response.status_code == 200
                lines = response.aiter_lines()

                async def until(method):
                    async for line in lines:
                        if line.startswith("data:") and (frame := json.loads(line[5:])).get("method") == method:
                            seen.append(frame)
                            return frame

                await asyncio.wait_for(until("notifications/subscriptions/acknowledged"), 5)
                await core.agent_send(principal("capy"), to="second", text="private inbox body")
                frame = await asyncio.wait_for(until("notifications/resources/updated"), 5)
    finally:
        server.should_exit = True
        await serving
    assert frame["params"]["uri"] == me["uri"]
    assert "private inbox body" not in json.dumps(seen)
