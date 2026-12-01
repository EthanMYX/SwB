from __future__ import annotations

import base64
import hashlib
import json
from functools import partial

import httpx
import pytest
import yaml
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from starlette.testclient import TestClient

from conftest import OWNER, PUBLIC, STATIC_KEY, Clock, access_verifier, base_config
from switchboard.app import create_app
from switchboard.auth import Principal
from switchboard.blocks import BlockError
from switchboard.blocks.lark.api import AUTH, MESSAGES
from switchboard.core import Switchboard

CREDENTIALS = {"app_id": "cli_fixture", "app_secret": "fake-app-secret",
               "verification_token": "fake-verification-token", "encrypt_key": "fake-encrypt-key"}
PATH = "/lark/lark/events"
TOKEN_PATH = "/api/connections/lark/credentials"
BOT_ID = "ou_bot"
OWNER_ID = "ou_owner"
GROUP = "oc_group"
DIRECT = "oc_direct"


def callback(client, clock, payload, *, signed=True, encrypt=True, age=0, invalid=False, path=PATH):
    body = json.dumps(payload).encode()
    if encrypt:
        iv = bytes(range(16))
        key = hashlib.sha256(CREDENTIALS["encrypt_key"].encode()).digest()
        pad = padding.PKCS7(128).padder()
        cipher = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
        body = json.dumps({"encrypt": base64.b64encode(iv + cipher.update(pad.update(body) + pad.finalize()) + cipher.finalize()).decode()}).encode()
    headers = {"Content-Type": "application/json"}
    if signed:
        timestamp = str(int(clock() - age))
        nonce = "fixture"
        signature = hashlib.sha256((timestamp + nonce + CREDENTIALS["encrypt_key"]).encode() + body).hexdigest()
        headers.update({"X-Lark-Request-Timestamp": timestamp, "X-Lark-Request-Nonce": nonce,
                        "X-Lark-Signature": "0" * 64 if invalid else signature})
    return client.post(path, headers=headers, content=body)


def event(number, *, chat_type="group", event_id=None, mentions=None, text="hello", root=None, parent=None, thread=None, post=None):
    message = {"chat_id": DIRECT if chat_type == "p2p" else GROUP, "chat_type": chat_type, "message_id": f"om_m{number}",
               "message_type": "post" if post is not None else "text",
               "content": json.dumps(post if post is not None else {"text": text})}
    for key, value in {"mentions": mentions, "root_id": root, "parent_id": parent, "thread_id": thread}.items():
        if value is not None:
            message[key] = value
    return {"schema": "2.0", "header": {"event_type": "im.message.receive_v1", "event_id": event_id or f"test-{number}",
                                     "app_id": CREDENTIALS["app_id"], "token": CREDENTIALS["verification_token"]},
            "event": {"sender": {"sender_type": "user", "sender_id": {"open_id": OWNER_ID}}, "message": message}}


@pytest.fixture
def run(tmp_path):
    requests = []

    def handler(request):
        payload = json.loads(request.content) if request.content else None
        requests.append((request, payload))
        if request.url.path == AUTH:
            assert payload == {"app_id": CREDENTIALS["app_id"], "app_secret": CREDENTIALS["app_secret"]}
            return httpx.Response(200, json={"code": 0, "tenant_access_token": "fake-tenant-token", "expire": 7200})
        assert request.headers["authorization"] == "Bearer fake-tenant-token"
        if request.url.path == "/open-apis/bot/v3/info":
            return httpx.Response(200, json={"code": 0, "bot": {"open_id": BOT_ID, "app_name": "Example bot"}})
        assert request.url.path.startswith(MESSAGES)
        if request.method == "GET":
            return httpx.Response(200, json={"code": 0, "data": {"items": [
                {"message_id": request.url.path.rsplit("/", 1)[-1], "chat_id": GROUP},
            ]}})
        return httpx.Response(200, json={"code": 0, "data": {"message_id": f"om_sent{len(requests)}"}})

    def start(*, credentials=True, **overrides):
        config = {"use": "lark", "spaces": {"default": {"owner_ids": [OWNER_ID], "chats": [GROUP]}},
                  "default_target": "agent:alpha", **overrides}
        path = tmp_path / "switchboard.yaml"
        path.write_text(yaml.safe_dump(base_config(version=2, blocks={"mcp": {"use": "mcp"}, "lark": config})))
        clock = Clock()
        core = Switchboard(path, tmp_path / "data", env={"SWITCHBOARD_KEY_ALPHA": STATIC_KEY}, access_verifier=access_verifier,
                           clock=clock, block_options={"lark": {"transport": httpx.MockTransport(handler)}})
        block = core.blocks["lark"]
        if credentials:
            block.save_credentials(CREDENTIALS, "admin:fixture")
        return core, block, TestClient(create_app(core, enable_updates=False), base_url=PUBLIC)

    return start, requests


def test_url_challenge_and_event_authentication(run):
    start, _ = run
    core, block, client = start()
    challenge = {"type": "url_verification", "token": CREDENTIALS["verification_token"], "challenge": "test-echo"}
    with client:
        for encrypt in (False, True):
            response = callback(client, core.clock, challenge, signed=False, encrypt=encrypt)
            assert response.status_code == 200
            assert response.json() == {"challenge": "test-echo"}
        assert callback(client, core.clock, {**challenge, "token": "wrong"}, signed=False).status_code == 403
        assert callback(client, core.clock, challenge, invalid=True).status_code == 403
        assert callback(client, core.clock, event(1), signed=False).status_code == 403
        assert callback(client, core.clock, event(1), encrypt=False).status_code == 403
        assert callback(client, core.clock, event(1), invalid=True).status_code == 403
        assert callback(client, core.clock, event(1), age=301).status_code == 403
        assert callback(client, core.clock, event(1), age=-301).status_code == 403
        unsigned_invalid = client.post(PATH, json={"encrypt": "bad"})
        assert unsigned_invalid.status_code == 403
        assert callback(client, core.clock, event(1, chat_type="p2p")).status_code == 200
        assert client.portal is not None
        client.portal.call(block._events.join)
        assert block.setup()["seen_chats"] == [{"id": DIRECT, "type": "p2p", "user_id": OWNER_ID}]
        assert client.portal.call(block.open_dm, "default", OWNER_ID) == DIRECT


def test_lark_event_dedupe_group_addressing_and_real_thread_mapping(run, monkeypatch):
    start, requests = run
    core, block, client = start()
    calls = {}
    ingest = block.ingest

    async def record(message):
        calls[message.message] = message, await ingest(message)

    monkeypatch.setattr(block, "ingest", record)
    bot = {"key": "@_user_1", "id": {"open_id": BOT_ID}}
    other = {"key": "@_user_2", "id": {"open_id": "ou_other"}}
    post = {"en_us": {"title": "Heading", "content": [[{"tag": "text", "text": "First "}, {"tag": "a", "text": "link"}],
                                                   [{"tag": "img"}, {"tag": "text", "text": "Second"}]]}}
    events = [
        event(1, chat_type="p2p", event_id="dup"),
        event(2, chat_type="p2p", event_id="dup"),
        event(3, mentions=[other], text="@_user_2 hi"),
        event(4, mentions=[bot, other], text="@_user_1 hello @_user_2", thread="omt_topic"),
        event(5, root="om_m4", parent="om_m4", thread="omt_topic", post=post),
        event(6, root="om_unrelated", parent="om_unrelated"),
    ]
    with client:
        for data in events:
            assert callback(client, core.clock, data).status_code == 200
        assert client.portal is not None
        client.portal.call(block._events.join)
        assert "om_m2" not in calls
        assert calls["om_m1"][0].dm and calls["om_m1"][1]["chat_kind"] == "dm"
        assert not calls["om_m3"][0].mention and calls["om_m3"][1] is None
        assert calls["om_m4"][0].text == "hello @_user_2" and calls["om_m4"][1]["chat_kind"] == "mention"
        assert calls["om_m5"][0].thread == "om_m4" and calls["om_m5"][0].reply_to == "om_m4"
        assert calls["om_m5"][0].text == "Heading\nFirst link\nSecond"
        assert calls["om_m5"][1]["chat_kind"] == "reply"
        assert calls["om_m6"][0].thread is None and calls["om_m6"][1] is None
        with pytest.raises(BlockError, match="Choose a message in this"):
            client.portal.call(partial(block.post, "default", DIRECT, "unexpected", root="om_m6"))
        mids = client.portal.call(partial(block.post, "default", GROUP, "a" * 4001, root="omt_topic", reply_to="om_m5"))
        assert isinstance(mids, list) and len(mids) == 2
        client.portal.call(partial(block.post, "default", GROUP, "quoted", root="om_m6", reply_to="om_m6"))
        client.portal.call(block.post, "default", GROUP, "top level")
        client.portal.call(block.edit, mids[0], "updated")
    replies = [(request.url.path, data) for request, data in requests if request.url.path.endswith("/reply")]
    assert [path for path, _ in replies] == [f"{MESSAGES}/om_m5/reply"] * 2 + [f"{MESSAGES}/om_m6/reply"]
    assert [data["reply_in_thread"] for _, data in replies] == [True, True, False]
    assert [len(json.loads(data["content"])["text"]) for _, data in replies] == [4000, 1, 6]
    (send, body), = [(request, data) for request, data in requests if request.url.path == MESSAGES]
    assert send.method == "POST" and send.url.params["receive_id_type"] == "chat_id" and body["receive_id"] == GROUP
    assert any(request.method == "PUT" and json.loads(data["content"])["text"] == "updated" for request, data in requests)
    assert [data for request, data in requests if request.url.path.endswith("/reactions")] == [
        {"reaction_type": {"emoji_type": "OK"}} for _ in range(3)
    ]


def test_lark_console_credentials_require_owner_csrf_and_stay_sealed(run):
    start, _ = run
    core, block, client = start(credentials=False)
    with client:
        assert client.post(TOKEN_PATH, json=CREDENTIALS).status_code in (401, 403)
        assert client.post(TOKEN_PATH, json=CREDENTIALS, headers=OWNER).status_code == 403
        csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
        headers = {**OWNER, "Origin": PUBLIC, "X-CSRF-Token": csrf}
        assert client.post(TOKEN_PATH, json={"app_id": "cli_bad"}, headers=headers).status_code == 400
        assert client.post(TOKEN_PATH, json=CREDENTIALS, headers=headers).json() == {"ok": True}
        status = client.get("/api/connections/lark", headers=OWNER)
        assert status.headers["cache-control"] == "no-store"
        assert status.json()["details"]["credentials_saved"]
        assert status.json()["details"]["request_url"] == PUBLIC + PATH
        sealed = core.store.one("SELECT sealed FROM block_secrets WHERE block = ?", (block.name,))["sealed"]
        assert all(entry not in sealed + status.text for entry in CREDENTIALS.values())
        assert json.loads(block.claims.get("credentials")) == CREDENTIALS


def test_lark_uses_shared_main_setup_and_commands(run):
    start, requests = run
    core, block, client = start(default_target=None)
    owner = Principal("owner", "fixture-owner", "key")
    challenge = {"type": "url_verification", "token": CREDENTIALS["verification_token"], "challenge": "test-echo"}
    with client:
        assert callback(client, core.clock, challenge, signed=False).status_code == 200
        assert client.portal is not None
        setup = partial(block.connect_steps, "lark", owner, None, None)
        [step] = client.portal.call(setup)["next"]
        assert step["call"] == {"tool": "chat_main_set", "arguments": {
            "block": "lark", "space": "default", "chat": "", "target": "<chosen target>",
        }}
        assert any(target["slug"] == "alpha" for target in step["choices"])
        csrf = client.get("/auth/session", headers=OWNER).json()["csrf"]
        response = client.put("/api/chat-routing", headers={**OWNER, "Origin": PUBLIC, "X-CSRF-Token": csrf},
                              json={**step["call"]["arguments"], "target": "alpha"})
        assert response.status_code == 200
        assert response.json()["spaces"][0]["main"]["level"] == "space"
        assert client.portal.call(setup)["next"] == []
        assert callback(client, core.clock, event(8, chat_type="p2p", text="/who")).status_code == 200
        client.portal.call(block._events.join)
        (answer,) = [json.loads(body["content"])["text"] for request, body in requests if request.url.path.endswith("/reply")]
        assert "answers here" in answer and "alpha" in answer.casefold()


def test_lark_offers_a_new_group_as_a_space(run):
    start, _ = run
    core, block, client = start(default_target=None)
    owner = Principal("owner", "fixture-owner", "key")
    challenge = {"type": "url_verification", "token": CREDENTIALS["verification_token"], "challenge": "test-echo"}
    with client:
        assert callback(client, core.clock, challenge, signed=False).status_code == 200
        block._chats["oc_newgroup0001"] = {"id": "oc_newgroup0001", "type": "group"}
        [step] = client.portal.call(partial(block.connect_steps, "lark", owner, "demo", None))["next"]
        assert step["by"] == "person" and step["link"] and "oc_newgroup0001" in step["do"]
        client.portal.call(core.registrations.approved, "SWB_REGISTER_" + step["pending"])
        assert core.blocks["lark"] is block and block.group_spaces["oc_newgroup0001"].startswith("group-")
