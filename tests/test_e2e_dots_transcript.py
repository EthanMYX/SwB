import json

from conftest import STATIC_KEY, base_config, call, payload
from test_connect import connect


def test_dots_prompt_flow_transcript(make, capsys):
    core, client = make(config=base_config(version=2, blocks={"mcp": {}, "dots": {"delivery": "mailbox"}}))
    core.auth._issue("fixture-client", core.cfg.resource, "chatgpt")
    log = []
    first = connect(client, "dots")
    log.append(("connect", {"what": "dots"}, first))
    step = next(s["call"] for s in first["next"] if s.get("call"))
    second = connect(client, "dots", choose=step["arguments"]["choose"])
    log.append(("connect", step["arguments"], second))
    assert second["state"] == "connected" and second["target"] == "dots:dot:chatgpt-dot"
    targets = payload(call(client, STATIC_KEY, "targets", {"block": "dots"}))
    log.append(("targets", {"block": "dots"}, {"result": targets, "next": []}))
    sent = payload(call(client, STATIC_KEY, "send", {"to": "dots:dot:chatgpt-dot", "task": "Test from SwB"}))
    log.append(("send", {"to": "dots:dot:chatgpt-dot", "task": "Test from SwB"}, {"result": sent, "next": []}))
    items = core.inbox.read(owner="chatgpt", since=0)["items"]
    assert any("Test from SwB" in (i.get("text") or "") for i in items)
    assert not any("restart" in json.dumps(s).lower() or "switchboard.yaml" in json.dumps(s) for _, _, out in log for s in out["next"])
    with capsys.disabled():
        for tool, args, out in log:
            print(f"\n> {tool}({json.dumps(args)})\n< {json.dumps({k: out[k] for k in out if k != 'guide'}, indent=1)}")
