"""End to end: SwB posts an owner message to a cloud API and returns the agent's reply."""

import json
import re
from urllib.parse import urlparse

import httpx
import pytest

from conftest import OWNER, STATIC_KEY, base_config, call, default_env, payload

KEY = "fixture-cloud-key"


class FakeCloudSession:
    def __init__(self, url, field):
        self.url = url
        self.field = field
        self.messages = []

    def __call__(self, request):
        assert request.url.host == urlparse(self.url).hostname and request.headers["authorization"] == f"Bearer {KEY}"
        if request.method != "POST" or str(request.url) != self.url:
            return httpx.Response(404, json={"detail": "not found"})
        self.messages.append(json.loads(request.content)[self.field])
        return httpx.Response(200, json={"ok": True})


@pytest.mark.parametrize(("app", "registration", "secret", "url", "field"), [
    ("devin", {"session": "devin-abc", "account": "org-1"}, "DEVIN_API_KEY",
     "https://api.devin.ai/v3/organizations/org-1/sessions/devin-abc/messages", "message"),
    ("multica", {"session": "MUL-7", "account": "ws-1", "mention": "agent-1"}, "MULTICA_TOKEN",
     "https://api.multica.ai/api/issues/MUL-7/comments", "content"),
])
def test_owner_message_reaches_the_cloud_session_and_the_reply_returns(make, app, registration, secret, url, field):
    core, client = make(base_config(version=2, blocks={"mcp": {}}), default_env())
    api = FakeCloudSession(url, field)
    core.destination("cloud-session").transport = httpx.MockTransport(api)
    code = core.connections.mint(agent=app, project=None, client=None, by="owner")["code"]
    agent_key = core.connections.redeem(code)["key"]

    step, = payload(call(client, agent_key, "cloud_session_register",
                         {"app": app, **registration}))["next"]
    path = urlparse(step["link"]).path
    page = client.get(path, headers=OWNER)
    assert page.status_code == 200 and 'type="password"' in page.text
    csrf = page.text.split('name="csrf" value="', 1)[1].split('"', 1)[0]
    assert client.post(path, data={"csrf": csrf, "token": KEY}, headers=OWNER).status_code < 400
    assert core.registrations.status(step["pending"]) == "approved" and core.secret(secret) == KEY

    sent = payload(call(client, STATIC_KEY, "send", {"to": f"agent:{app}", "task": "Rebase the release branch."}))
    assert sent["fired"] is True
    message, = api.messages
    assert "Rebase the release branch." in message
    conversation = re.search(r'reply\(conversation="([^"]+)"', message)[1]
    assert conversation == sent["conversation"]

    payload(call(client, agent_key, "reply", {"conversation": conversation, "text": "Rebased.", "final": True}))
    answers = payload(call(client, STATIC_KEY, "inbox", {"since_cursor": 0}))["items"]
    assert [a["text"] for a in answers if a["from"].get("agent") == app] == ["Rebased."]
