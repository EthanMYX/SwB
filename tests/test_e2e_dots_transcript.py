import json
from urllib.parse import urlparse

from conftest import OWNER, STATIC_KEY, base_config, call, payload
from test_connect import connect


def approve(client, link):
    path = urlparse(link).path
    page = client.get(path, headers=OWNER)
    assert page.status_code == 200 and 'value="approve"' in page.text and 'type="password"' not in page.text
    csrf = page.text.split('name="csrf" value="', 1)[1].split('"', 1)[0]
    return client.post(path, data={"csrf": csrf, "token": "approve"}, headers=OWNER)


def test_dots_self_register_with_an_approval_link(make, capsys):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}, "dots": {"delivery": "mailbox"}}))
    core.auth._issue("fixture-client", core.cfg.resource, "chatgpt")
    log = []
    first = connect(client, "dots")
    log.append(("connect", {"what": "dots"}, first))
    [link_step, again] = first["next"]
    assert link_step["by"] == "person" and link_step["link"].startswith(core.cfg.public_url)
    assert not core.store.q("SELECT 1 FROM dot_targets")
    done = approve(client, link_step["link"])
    log.append(("owner opens link and presses Approve", {}, {"status": done.status_code, "next": []}))
    assert done.status_code == 200
    second = connect(client, "dots")
    log.append(("connect", again["call"]["arguments"], second))
    targets = payload(call(client, STATIC_KEY, "targets", {"block": "dots"}))
    log.append(("targets", {"block": "dots"}, {"result": targets, "next": []}))
    sent = payload(call(client, STATIC_KEY, "send", {"to": "dots:dot:chatgpt-dot", "task": "Test from SwB"}))
    log.append(("send", {"to": "dots:dot:chatgpt-dot", "task": "Test from SwB"}, {"result": sent, "next": []}))
    assert sent["mode"] == "mailbox"
    items = core.inbox.read(owner="chatgpt", since=0)["items"]
    assert any("Test from SwB" in (i.get("text") or "") for i in items)
    assert core.registrations.status(link_step["pending"]) == "approved"
    assert not approve_again(client, link_step["link"])
    assert not any("restart" in json.dumps(s).lower() or "switchboard.yaml" in json.dumps(s) for _, _, out in log for s in out["next"])
    with capsys.disabled():
        for tool, args, out in log:
            print(f"\n> {tool}({json.dumps(args)})\n< {json.dumps({k: out[k] for k in out if k != 'guide'}, indent=1)}")


def approve_again(client, link):
    return client.get(urlparse(link).path, headers=OWNER).status_code == 200


def test_dot_registration_waits_for_the_owner(make):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}, "dots": {"delivery": "mailbox"}}))
    core.auth._issue("fixture-client", core.cfg.resource, "chatgpt")
    first = connect(client, "dots")
    again = connect(client, "dots")
    assert first["next"][0]["pending"] == again["next"][0]["pending"]
    assert core.registrations.status(first["next"][0]["pending"]) == "pending"
    assert not core.store.q("SELECT 1 FROM dot_targets")
