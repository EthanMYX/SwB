import json

import httpx
import pytest

from conftest import STATIC_KEY, base_config, call, default_env, error_text, payload
from switchboard.blocks.cloud_session import PRESETS
from switchboard.registrations import PREFIX

KEY = "fixture-cloud-key"
RUN_URL = "https://api.boxes.dev/v1/automations/auto_1/run"
EXPECTED = {
    "devin": ("https://api.devin.ai/v3/organizations/org-1/sessions/ses-1/messages", lambda text: {"message": text}),
    "tembo": ("https://api.tembo.io/v1/messages", lambda text: {"sessionId": "ses-1", "content": text}),
    "factory": ("https://api.factory.ai/api/v0/sessions/ses-1/messages", lambda text: {"text": text}),
    "hoplite": ("https://api.hoplite.sh/api/threads/ses-1/messages", lambda text: {"content": text}),
    "boxes": (RUN_URL, lambda text: {"prompt": text, "target": {"kind": "existing_thread", "threadId": "ses-1"}}),
}
EXTRA = {"devin": {"account": "org-1"}, "boxes": {"url": RUN_URL}}


class FakeAPI:
    def __init__(self, status=200):
        self.status = status
        self.requests = []

    def __call__(self, request):
        self.requests.append(request)
        return httpx.Response(self.status, json={"ok": True})


def paired(core, agent):
    code = core.connections.mint(agent=agent, project=None, client=None, by="owner")["code"]
    return core.connections.redeem(code)["key"]


def setup(make, app, env=None, status=200):
    core, client = make(base_config(version=2, blocks={"mcp": {}}), {**default_env(), **(env or {})})
    api = FakeAPI(status)
    core.destination("cloud-session").transport = httpx.MockTransport(api)
    return core, client, api, paired(core, app)


def test_presets_cover_group_three_apps():
    assert sorted(PRESETS) == sorted(EXPECTED)


@pytest.mark.parametrize("app", sorted(EXPECTED))
def test_mailbox_message_posts_into_the_cloud_session(make, app):
    core, client, api, key = setup(make, app, {PRESETS[app]["secret"]: KEY})
    out = payload(call(client, key, "cloud_session_register", {"app": app, "session": "ses-1", **EXTRA.get(app, {})}))
    assert out["next"] == [] and f"agent:{app}" in out["done"][0]
    sent = payload(call(client, STATIC_KEY, "send", {"to": f"agent:{app}", "task": "Ship the fix."}))
    assert sent["fired"] is True
    request, = api.requests
    url, body = EXPECTED[app]
    assert str(request.url) == url
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.headers["idempotency-key"] == sent["conversation"]
    text = json.loads(request.content)
    assert text == body(text_of(text))
    assert f'reply(conversation="{sent["conversation"]}"' in text_of(text) and "Ship the fix." in text_of(text)


def text_of(body):
    return body.get("message") or body.get("content") or body.get("text") or body.get("prompt")


def test_missing_key_returns_an_approval_link_and_approval_saves_it(make):
    core, client, api, key = setup(make, "tembo")
    out = payload(call(client, key, "cloud_session_register", {"app": "tembo", "session": "ses-1"}))
    step, = out["next"]
    assert step["by"] == "person" and step["link"].startswith("https://") and "Tembo API key" in step["do"]
    import asyncio

    core.claims.save_secret(PREFIX + step["pending"], KEY)
    asyncio.run(core.registrations.approved(PREFIX + step["pending"]))
    assert core.secret("TEMBO_API_KEY") == KEY
    assert payload(call(client, STATIC_KEY, "send", {"to": "agent:tembo", "task": "Hello."}))["fired"] is True
    assert len(api.requests) == 1


def test_rejected_key_keeps_the_message_in_the_mailbox(make):
    core, client, api, key = setup(make, "hoplite", {"HOPLITE_API_KEY": KEY}, status=401)
    call(client, key, "cloud_session_register", {"app": "hoplite", "session": "ses-1"})
    sent = payload(call(client, STATIC_KEY, "send", {"to": "agent:hoplite", "task": "Hello."}))
    assert sent["fired"] is False and sent["outcome"] == "failed"
    items = payload(call(client, key, "inbox", {}))["items"]
    assert [item["handle"] for item in items if item["text"] == "Hello."] == [sent["conversation"]]


@pytest.mark.parametrize(("args", "message"), [
    ({"app": "unknown", "session": "ses-1"}, "Choose an app"),
    ({"app": "devin", "session": "ses-1"}, "organization ID"),
    ({"app": "boxes", "session": "ses-1", "url": "http://insecure.test/run"}, "run endpoint"),
    ({"app": "factory", "session": "../x"}, "session ID"),
])
def test_register_checks_its_fields(make, args, message):
    _, client, _, key = setup(make, "devin")
    assert message in error_text(call(client, key, "cloud_session_register", args))
