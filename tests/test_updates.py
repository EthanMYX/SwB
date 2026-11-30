from __future__ import annotations

import asyncio
import hashlib
import json
import os
from types import SimpleNamespace

import httpx
import pytest

from conftest import OWNER, PUBLIC, STATIC_KEY, Clock, base_config, call, default_env, payload
from switchboard.config import ConfigError, _updates
from switchboard.owner_delivery import OWNER_ACTIVE_WINDOW_S
from switchboard.update_releases import PYPI_SIMPLE, SIMPLE_MEDIA_TYPE, UpdateError, releases, stage_wheel
from switchboard.updates import COMPANION_RELEASE, IDLE_SECONDS, REQUEST_TIMEOUT, read_state

WHEEL = b"verified wheel bytes"
SHA = hashlib.sha256(WHEEL).hexdigest()
CONFIG = base_config(version=2, blocks={"mcp": {}})


def listing(version, **kwargs):
    file = f"swb_one-{version}-py3-none-any.whl"
    return {"filename": file, "url": f"https://files.pythonhosted.org/packages/ab/cd/abcdef/{file}",
            "hashes": {"sha256": SHA}, "yanked": False, "requires-python": ">=3.12", **kwargs}


def releases_http(*files, wheel=WHEEL):
    def handle(request):
        if str(request.url) == PYPI_SIMPLE:
            assert request.headers["Accept"] == SIMPLE_MEDIA_TYPE
            return httpx.Response(200, headers={"Content-Type": SIMPLE_MEDIA_TYPE}, json={"name": "swb-one", "files": files})
        if request.url.host == "files.pythonhosted.org":
            return httpx.Response(200, content=wheel)
        raise AssertionError(f"unexpected host {request.url.host}")
    return httpx.MockTransport(handle)


def test_updates_config_selects_automatic_stable_and_validates_inputs():
    assert _updates(None).automatic and _updates(None).channel == "stable"
    assert _updates({"channel": "1.10", "automatic": False, "owner_project": "demo"}).owner_project == "demo"
    for invalid in (False, {"automatic": "off"}, {"channel": 1.0}, {"channel": "nightly"},
                    {"channel": "1.2.3"}, {"owner_project": "General"}, {"url": "https://example.test"}):
        with pytest.raises(ConfigError):
            _updates(invalid)


async def test_release_selection_ignores_prereleases_yanked_and_source_and_sorts_numerically(tmp_path):
    transport = releases_http(listing("1.9.1"), listing("1.10.0"), listing("1.11.0rc1"),
                              listing("1.12.0", yanked="release withdrawn"),
                              {"filename": "swb_one-3.0.0.tar.gz", "yanked": False})
    async with httpx.AsyncClient(transport=transport) as client:
        candidates = await releases(client)
        assert [release.version for release in candidates] == ["1.10.0", "1.9.1"]
        wheel = await stage_wheel(client, candidates[0], tmp_path)
        assert wheel.read_bytes() == WHEEL
        assert list(tmp_path.iterdir()) == [wheel]


@pytest.mark.parametrize("override", [
    {"url": "https://unrelated.example/packages/ab/swb_one-1.2.3-py3-none-any.whl"},
    {"url": "https://files.pythonhosted.org@unrelated.example/packages/ab/swb_one-1.2.3-py3-none-any.whl"},
    {"hashes": {"sha256": "not-a-hash"}},
    {"requires-python": "???"},
])
async def test_release_metadata_rejects_invalid_artifact(override):
    async with httpx.AsyncClient(transport=releases_http(listing("1.2.3", **override))) as client:
        with pytest.raises(UpdateError):
            await releases(client)


async def test_bad_download_never_publishes_wheel(tmp_path):
    async with httpx.AsyncClient(transport=releases_http(listing("1.2.3"), wheel=b"changed")) as client:
        candidate, = await releases(client)
        with pytest.raises(UpdateError, match="SHA-256"):
            await stage_wheel(client, candidate, tmp_path)
    assert not list(tmp_path.iterdir())


def owner_headers(core):
    return {**OWNER, "Origin": PUBLIC, "X-CSRF-Token": core.auth.csrf("owner@example.test")}


def test_console_owner_auth_csrf_and_pinned_major_update(make, monkeypatch, tmp_path):
    monkeypatch.setattr("switchboard.updates.sys", SimpleNamespace(prefix=str(tmp_path)))
    core, client = make(config={**CONFIG, "updates": {"channel": "1.0"}})
    core.updates.installed = "1.0.0"
    core.http_transport = releases_http(listing("1.0.1"), listing("1.2.0"), listing("2.0.0"))
    assert client.get("/api/update").status_code == 401
    assert client.get("/api/update", headers={"Authorization": f"Bearer {STATIC_KEY}"}).status_code == 401
    assert client.post("/api/update", headers=OWNER).status_code == 403
    before = client.get("/api/update", headers=OWNER).json()
    assert (before["available"], before["action"], before["action_key"], before["action_args"]) == (None, None, None, None)
    response = client.post("/api/update", headers=owner_headers(core))
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    result = response.json()
    assert (result["available"], result["reason"], result["started"]) == ("1.0.1", "manual", False)
    command = "python -m pip install swb.one==1.0.1"
    assert result["action"] == f"Run {command}."
    assert result["action_key"] == "server.update.action.run"
    assert result["action_args"] == {"command": command}
    assert client.get("/api/update", headers={**OWNER, "Accept-Language": "es"}).json() == result
    assert [row["version"] for row in core.store.q("SELECT version FROM update_prompts ORDER BY rowid")] == ["2.0.0", "1.0.1"]


def test_candidate_traffic_waits_for_a_matching_applied_receipt(make):
    core, client = make(config=CONFIG, env={**default_env(), "SWB_UPDATE_CANDIDATE": "1.0.1"})
    updates = core.updates
    updates.installed = "1.0.1"
    assert client.get("/api/update", headers=OWNER).status_code == 503
    assert client.get("/healthz").json()["version"] == "1.0.1"
    updates.path.mkdir()
    updates.result.write_text(json.dumps({"version": "1.0.0", "outcome": "applied"}))
    assert client.get("/api/update", headers=OWNER).status_code == 503
    updates.result.write_text(json.dumps({"version": "1.0.1", "outcome": "applied"}))
    updates._outcome()
    assert not updates.result.exists()
    assert client.get("/api/update", headers=OWNER).status_code == 200
    assert updates._run_status("1.0.1") == "applied"
    updates.candidate = "1.0.1"
    assert not updates.blocking_traffic()


async def test_candidate_defers_background_writes_until_promotion(amake, monkeypatch):
    started = asyncio.Event()
    monkeypatch.setattr("switchboard.memory_git.MemoryGit.start", lambda _: started.set())
    core, _ = await amake(config=CONFIG, env={**default_env(), "SWB_UPDATE_CANDIDATE": "1.0.1"})
    updates = core.updates
    updates.installed = "1.0.1"
    assert updates.blocking_traffic() and not started.is_set()
    updates.path.mkdir(mode=0o700)
    updates.result.write_text(json.dumps({"version": "1.0.1", "outcome": "applied"}))
    updates._outcome()
    await asyncio.wait_for(started.wait(), 2)


async def test_compose_waits_for_verified_image_and_can_queue_it_later(amake, monkeypatch):
    clock = Clock()
    core, _ = await amake(config=CONFIG, clock=clock, env={**default_env(), "SWB_COMPOSE_ORIGIN": "http://localhost:8870",
                                                           "SWB_UPDATE_IMAGE_SUPERVISED": "1"})
    updates = core.updates
    updates.installed = "1.0.0"
    core.http_transport = releases_http(listing("1.0.1"))
    image = "ghcr.io/zhehanzhang/swb@sha256:" + "a" * 64
    published = False

    async def resolve(client, version, *, target):
        assert version == "1.0.1" and target == "runtime"
        if not published:
            raise UpdateError("image not yet published")
        return image

    monkeypatch.setattr("switchboard.updates.resolve_image", resolve)
    clock.t += IDLE_SECONDS
    async with updates._client() as client:
        await updates._check(client)
        await updates._evaluate(client)
        status = updates.status()
        assert status["reason"] == "verification_failed"
        assert status["action"] == "Wait for the official runtime image for SwB 1.0.1 to become available in GHCR."
        assert status["action_key"] == "server.update.action.wait"
        assert status["action_args"] == {"target": "runtime", "product": "SwB", "version": "1.0.1", "registry": "GHCR"}
        assert not updates.request.exists()
        published = True
        await updates._check(client)
        await updates._evaluate(client)
    assert read_state(updates.request) == {"version": "1.0.1", "image": image}


async def test_verified_request_defers_until_idle_and_records_rollback(amake):
    clock = Clock()
    core, _ = await amake(config=CONFIG, env={**default_env(), "SWB_UPDATE_SUPERVISED": "1"}, clock=clock)
    updates = core.updates
    updates.installed = "1.0.0"
    core.http_transport = releases_http(listing("1.0.1"))
    response = await updates.manual_check()
    assert response["started"] and response["reason"] == "idle"
    assert not updates.request.exists()
    clock.t += IDLE_SECONDS
    updates.active_requests = 1
    async with updates._client() as client:
        await updates._evaluate(client)
        assert not updates.request.exists()
        updates.active_requests = 0
        await updates._evaluate(client)
        request = read_state(updates.request)
        assert request == {"version": "1.0.1", "sha256": SHA, "wheel": str(updates.path / listing("1.0.1")["filename"])}
        updates.result.write_text(json.dumps({"version": "1.0.1", "outcome": "rolled_back", "reason": "health"}))
        updates._outcome()
        await updates._evaluate(client)
    assert not updates.request.exists() and not updates.result.exists()
    assert updates.status()["reason"] == "rolled_back"
    assert [row["outcome"] for row in core.store.q("SELECT outcome FROM audit WHERE action = 'update_attempt' ORDER BY id")] == [
        "verifying", "started", "rolled_back",
    ]


async def test_unresponsive_supervisor_notifies_owner_without_removing_its_ticket(amake):
    clock = Clock()
    core, _ = await amake(config=CONFIG, env={**default_env(), "SWB_UPDATE_SUPERVISED": "1"}, clock=clock)
    updates = core.updates
    updates.installed = "1.0.0"
    core.http_transport = releases_http(listing("1.0.1"))
    clock.t += IDLE_SECONDS
    async with updates._client() as client:
        await updates._check(client)
        await updates._evaluate(client)
    os.utime(updates.request, (clock.t, clock.t))
    clock.t += REQUEST_TIMEOUT
    updates._outcome()
    updates._outcome()
    assert updates.request.exists()
    assert updates.status()["reason"] == "apply_stalled" and not updates.status()["started"]
    assert core.inbox.pending_owner_count() == 1


async def test_failed_verification_records_and_routes_one_notice(amake):
    clock = Clock()
    core, _ = await amake(config=CONFIG, env={**default_env(), "SWB_UPDATE_SUPERVISED": "1"}, clock=clock)
    updates = core.updates
    updates.installed = "1.0.0"
    core.http_transport = releases_http(listing("1.0.1"), wheel=b"changed")
    core.projects.create(slug="demo", name="Demo")
    core.routes.set(destination="agent", project="demo", agent=None, target={"agent": "claude"}, defaults=None,
                    allow_override=True, note="", by="owner")
    capy_key = core.auth.verify_bearer(STATIC_KEY)
    core.owner_delivery.record_activity(capy_key)
    clock.t += IDLE_SECONDS
    async with updates._client() as client:
        await updates._check(client)
        await updates._evaluate(client)
        await updates._evaluate(client)
        updates._prompt("1.0.1", "disabled")
    assert not updates.request.exists()
    capy = core.inbox.read(owner="capy", since=0, advance=False)["items"]
    assert len(capy) == 1 and "could not verify" in capy[0]["text"] and capy[0]["resolved_by"] == "active"
    assert not core.inbox.read(owner="owner", since=0, advance=False)["items"]
    clock.t += OWNER_ACTIVE_WINDOW_S
    updates._prompt("1.0.1", "disabled")
    [fallback] = core.inbox.read(owner="claude", since=0, advance=False)["items"]
    assert fallback["resolved_by"] == "project"


def test_companion_update_status_is_device_only_and_has_no_freeform_inputs(make):
    def release(request):
        assert str(request.url) == COMPANION_RELEASE
        return httpx.Response(200, json={"tag_name": "v1.2.3", "draft": False, "prerelease": False})

    core, client = make(config=CONFIG)
    core.http_transport = httpx.MockTransport(release)
    body = {"current": "1.0.0", "target": "1.2.3", "outcome": "failed"}
    path = "/companion/update-status"
    assert client.post(path, headers=owner_headers(core), json=body).status_code == 401
    code = payload(call(client, STATIC_KEY, "companion_code"))["code"]
    paired = client.post("/companion/pair", json={"code": code, "name": "Mac", "platform": "darwin", "capabilities": []}).json()
    key = {"Authorization": f"Bearer {paired['device_key']}"}
    assert client.post(path, headers=key, json={**body, "action": "untrusted"}).status_code == 400
    assert client.post(path, headers=key, json={**body, "target": "1.2.4"}).status_code == 409
    assert client.post(path, headers=key, json=body).status_code == 200
    assert client.post(path, headers=key, json=body).status_code == 200
    assert core.store.one("SELECT version FROM update_prompts")["version"] == "companion:1.2.3"
    [prompt] = core.inbox.read(owner="capy", since=0, advance=False)["items"]
    assert "SwB Companion 1.2.3" in prompt["text"]
    handle = core.store.one("SELECT title, meta FROM handles JOIN update_prompts USING (handle)")
    meta = json.loads(handle["meta"])
    assert handle["title"] == prompt["subject"] == "Update SwB Companion to 1.2.3"
    assert meta["display_title_key"] == "server.inbox.title.update"
    assert meta["display_title_args"] == {"product": "SwB Companion", "version": "1.2.3"}
    assert not {"display_title_key", "display_title_args"} & prompt.keys()
    outcomes = core.store.q("SELECT outcome FROM audit WHERE action = 'companion_update' AND origin = 'companion' ORDER BY id")
    assert [row["outcome"] for row in outcomes] == ["refused", "refused", "failed", "failed"]
