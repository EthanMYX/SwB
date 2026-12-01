"""End to end: the owner sends to a cloud agent, SwB posts into its Devin session through a fake Devin API, and the agent's
reply comes back to the owner."""

import json
import re
from urllib.parse import urlparse

import httpx

from conftest import OWNER, STATIC_KEY, base_config, call, default_env, payload

KEY = "fixture-devin-key"


class FakeDevin:
    def __init__(self):
        self.sessions = {"org-1/devin-abc": []}

    def __call__(self, request):
        assert request.url.host == "api.devin.ai" and request.headers["authorization"] == f"Bearer {KEY}"
        match = re.fullmatch(r"/v3/organizations/([^/]+)/sessions/([^/]+)/messages", request.url.path)
        session = self.sessions.get(f"{match[1]}/{match[2]}") if match else None
        if request.method != "POST" or session is None:
            return httpx.Response(404, json={"detail": "not found"})
        session.append(json.loads(request.content)["message"])
        return httpx.Response(200, json={"ok": True})


def test_owner_message_reaches_the_devin_session_and_the_reply_returns(make):
    core, client = make(base_config(version=2, blocks={"mcp": {}}), default_env())
    devin = FakeDevin()
    core.destination("cloud-session").transport = httpx.MockTransport(devin)
    code = core.connections.mint(agent="devin", project=None, client=None, by="owner")["code"]
    agent_key = core.connections.redeem(code)["key"]

    step, = payload(call(client, agent_key, "cloud_session_register",
                         {"app": "devin", "session": "devin-abc", "account": "org-1"}))["next"]
    path = urlparse(step["link"]).path
    page = client.get(path, headers=OWNER)
    assert page.status_code == 200 and 'type="password"' in page.text
    csrf = page.text.split('name="csrf" value="', 1)[1].split('"', 1)[0]
    assert client.post(path, data={"csrf": csrf, "token": KEY}, headers=OWNER).status_code < 400
    assert core.registrations.status(step["pending"]) == "approved" and core.secret("DEVIN_API_KEY") == KEY

    sent = payload(call(client, STATIC_KEY, "send", {"to": "agent:devin", "task": "Rebase the release branch."}))
    assert sent["fired"] is True
    message, = devin.sessions["org-1/devin-abc"]
    assert "Rebase the release branch." in message
    conversation = re.search(r'reply\(conversation="([^"]+)"', message)[1]
    assert conversation == sent["conversation"]

    payload(call(client, agent_key, "reply", {"conversation": conversation, "text": "Rebased.", "final": True}))
    answers = payload(call(client, STATIC_KEY, "inbox", {"since_cursor": 0}))["items"]
    assert [a["text"] for a in answers if a["from"].get("agent") == "devin"] == ["Rebased."]
