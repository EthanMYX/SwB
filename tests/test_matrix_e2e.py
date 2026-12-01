"""Real Matrix DM and reply through SwB and a disposable Synapse server."""

import json
import os
import secrets
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote
from uuid import uuid4

import httpx
import pytest
import yaml
from starlette.testclient import TestClient

from conftest import PUBLIC, STATIC_KEY, call, payload
from switchboard.app import create_app
from switchboard.core import Switchboard

pytestmark = pytest.mark.skipif(os.environ.get("SWB_MATRIX_E2E") != "1", reason="Set SWB_MATRIX_E2E=1 to run Synapse")
SYNAPSE_IMAGE = "matrixdotorg/synapse:v1.166.0"
SERVER_NAME = "matrix.test"
CLIENT_API = "/_matrix/client/v3"


def wait_for(check, description, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if result := check():
            return result
        time.sleep(0.1)
    pytest.fail(f"Timed out waiting for {description}")


def docker(*args):
    return subprocess.run(["docker", *args], capture_output=True, text=True, check=True, timeout=180).stdout.strip()


@pytest.fixture
def synapse(tmp_path):
    name = f"swb-matrix-e2e-{uuid4().hex}"
    with TemporaryDirectory(dir=tmp_path) as data:
        config = Path(data) / "homeserver.yaml"
        mount = ("--volume", f"{data}:/data", "--user", f"{os.getuid()}:{os.getgid()}")
        docker("run", "--rm", *mount, "--env", f"SYNAPSE_SERVER_NAME={SERVER_NAME}",
               "--env", "SYNAPSE_REPORT_STATS=no", SYNAPSE_IMAGE, "generate")
        with config.open("a") as stream:
            stream.write("\nenable_registration: true\nenable_registration_without_verification: true\n")
        try:
            docker("run", "--detach", "--rm", "--name", name, "--publish", "127.0.0.1::8008", *mount, SYNAPSE_IMAGE)
            address = docker("port", name, "8008/tcp")
            with httpx.Client(base_url=f"http://{address}", trust_env=False, timeout=2) as client:
                def ready():
                    try:
                        result = client.get("/_matrix/client/versions").raise_for_status().json()
                    except (httpx.TransportError, httpx.HTTPStatusError):
                        return False
                    return "v1.12" in result["versions"]

                wait_for(ready, "Synapse Client-Server API v1.12", timeout=30)
            yield f"http://{address}"
        finally:
            removed = subprocess.run(["docker", "rm", "--force", name], capture_output=True, timeout=30, check=False)
            if b"No such container" not in removed.stderr:
                removed.check_returncode()


def register(client, username):
    path = f"{CLIENT_API}/register"
    args = {"username": username, "password": secrets.token_urlsafe(24)}
    response = client.post(path, json=args)
    assert response.status_code == 401
    challenge = response.json()
    assert {"stages": ["m.login.dummy"]} in challenge["flows"]
    args["auth"] = {"type": "m.login.dummy", "session": challenge["session"]}
    account = client.post(path, json=args).raise_for_status().json()
    assert account["user_id"] == f"@{username}:{SERVER_NAME}"
    return account["user_id"], account["access_token"]


def test_matrix_owner_dm_round_trip(tmp_path, synapse):
    asked = "Matrix end-to-end question"
    answer = "Matrix end-to-end answer"
    owner_key = "m" * 32
    wakes = []

    def fake_agent(request):
        assert request.url.path == "/v1/claude_code/routines/trig_MATRIXE2E/fire"
        wakes.append(json.loads(request.content)["text"])
        return httpx.Response(200, json={"claude_code_session_id": "session_matrix_e2e"})

    with httpx.Client(base_url=synapse, trust_env=False, timeout=6) as owner:
        owner_id, owner_token = register(owner, "owner")
        bot_id, bot_token = register(owner, "swb")
        owner.headers["Authorization"] = f"Bearer {owner_token}"
        config = tmp_path / "switchboard.yaml"
        config.write_text(yaml.safe_dump({
            "version": 2, "public_url": PUBLIC,
            "blocks": {
                "mcp": {"use": "mcp"},
                "matrix": {
                    "use": "matrix", "homeserver": synapse, "agents": {"claude": "*"},
                    "spaces": {"home": {"owner_ids": [owner_id]}},
                },
                "claude-routine": {"use": "claude-routine", "routines": {
                    "matrix-e2e": {"routine_id": "trig_MATRIXE2E", "token_env": "E2E_ROUTINE_TOKEN"},
                }},
            },
        }))
        core = Switchboard(config, tmp_path / "data", env={
            "SWB_KEY_OWNER": owner_key, "SWITCHBOARD_KEY_CLAUDE": STATIC_KEY, "E2E_ROUTINE_TOKEN": "sk-ant-e2e-fake-token",
        }, block_options={"claude-routine": {"transport": httpx.MockTransport(fake_agent)}})
        matrix = core.blocks["matrix"]
        core.claims.save_secret("MATRIX_BOT_TOKEN", bot_token)
        with TestClient(create_app(core), base_url=PUBLIC) as swb:
            wait_for(lambda: swb.portal.call(matrix.connected), "the Matrix bot's whoami and initial sync")
            assert swb.portal.call(lambda: matrix.bot_user_id) == bot_id

            room_id = owner.post(f"{CLIENT_API}/createRoom", json={
                "preset": "private_chat", "is_direct": True, "invite": [bot_id],
            }).raise_for_status().json()["room_id"]
            room = f"{CLIENT_API}/rooms/{quote(room_id, safe='')}"

            def joined_state():
                state = owner.get(f"{room}/state").raise_for_status().json()
                if any(event["type"] == "m.room.member" and event["state_key"] == bot_id
                       and event["content"]["membership"] == "join" for event in state):
                    return state
                return None

            state = wait_for(joined_state, "SwB to join the invited DM")
            assert not any(event["type"] == "m.room.encryption" for event in state)
            payload(call(swb, owner_key, "chat_main_set",
                         {"block": "matrix", "space": "home", "chat": room_id, "target": "matrix-e2e"}))
            since = owner.get(f"{CLIENT_API}/sync").raise_for_status().json()["next_batch"]
            event_id = owner.put(f"{room}/send/m.room.message/{uuid4().hex}", json={
                "msgtype": "m.text", "body": asked,
            }).raise_for_status().json()["event_id"]

            def ingested():
                row = core.store.one("SELECT data FROM inbox WHERE kind = 'matrix_event'")
                relay = core.store.one("SELECT handle FROM chat_relays WHERE block = 'matrix' AND reply_to = ?", (event_id,))
                return (json.loads(row["data"]), relay["handle"]) if row and relay and wakes else None

            event, handle = wait_for(lambda: swb.portal.call(ingested), "the owner DM to reach the agent")
            assert (event["chat_kind"], event["trust"], event["raw_text"]) == ("dm", "owner", asked)
            assert event["route_level"] == "chat"
            assert (event["from"]["user"], event["from"]["channel"], event["from"]["message"]) == (owner_id, room_id, event_id)
            assert len(wakes) == 1 and asked in wakes[0]
            def room_updates():
                nonlocal since
                sync = owner.get(f"{CLIENT_API}/sync", params={"since": since, "timeout": 1000}).raise_for_status().json()
                since = sync["next_batch"]
                return sync.get("rooms", {}).get("join", {}).get(room_id, {})

            def bot_typing():
                return any(event["type"] == "m.typing" and bot_id in event["content"]["user_ids"]
                           for event in room_updates().get("ephemeral", {}).get("events", []))

            wait_for(bot_typing, "the Matrix typing indicator")
            assert payload(call(swb, STATIC_KEY, "reply", {"conversation": handle, "text": answer}))["delivered"]

            def find_reply():
                events = room_updates().get("timeline", {}).get("events", [])
                return next((event for event in events if event["sender"] == bot_id and event["type"] == "m.room.message"), None)

            reply = wait_for(find_reply, "the bot's reply in the owner's DM")
            assert reply["content"]["msgtype"] == "m.text"
            assert answer in reply["content"]["body"]
            assert reply["content"]["m.relates_to"]["m.in_reply_to"]["event_id"] == event_id
