from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import tarfile
from pathlib import Path

import httpx
import pytest

from switchboard.update_images import ImageUnavailable, ImageUpdateError, image_action, image_action_details, image_target, resolve_image


ROOT = Path(__file__).resolve().parents[1]
INDEX = "application/vnd.oci.image.index.v1+json"
BODY = json.dumps({"schemaVersion": 2, "mediaType": INDEX, "manifests": []}).encode()
DIGEST = f"sha256:{hashlib.sha256(BODY).hexdigest()}"
IMAGE = f"ghcr.io/zhehanzhang/swb@{DIGEST}"


@pytest.mark.parametrize(("target", "tag"), [("runtime", "1.2.3"), ("paas", "1.2.3-paas")])
async def test_pins_the_verified_manifest_for_each_official_target(target, tag):
    def registry(request):
        assert request.url.scheme == "https" and request.url.host == "ghcr.io"
        if request.url.path == "/token":
            assert request.url.params["scope"] == "repository:zhehanzhang/swb:pull"
            assert "Authorization" not in request.headers
            return httpx.Response(200, json={"token": "fake-token"})
        assert request.url.path == f"/v2/zhehanzhang/swb/manifests/{tag}"
        assert request.headers["Authorization"] == "Bearer fake-token"
        assert INDEX in request.headers["Accept"]
        return httpx.Response(200, headers={"Content-Type": INDEX, "Docker-Content-Digest": DIGEST}, content=BODY)

    async with httpx.AsyncClient(transport=httpx.MockTransport(registry)) as client:
        assert await resolve_image(client, "1.2.3", target=target) == IMAGE


@pytest.mark.parametrize("invalid", ["missing", "different-digest", "different-body", "html", "redirect"])
async def test_refuses_missing_or_unverified_ghcr_images(invalid):
    def registry(request):
        if request.url.path == "/token":
            return httpx.Response(200, json={"token": "fake"})
        assert request.url.path.endswith("/1.0.0-paas")
        if invalid == "missing":
            return httpx.Response(404)
        if invalid == "redirect":
            return httpx.Response(302, headers={"Location": "https://example.test/external"})
        headers = {"Content-Type": INDEX, "Docker-Content-Digest": DIGEST}
        if invalid == "html":
            headers["Content-Type"] = "text/html"
        elif invalid == "different-digest":
            headers["Docker-Content-Digest"] = "sha256:" + "0" * 64
        return httpx.Response(200, headers=headers, content=BODY + (b" " if invalid == "different-body" else b""))

    async with httpx.AsyncClient(transport=httpx.MockTransport(registry), follow_redirects=True) as client:
        with pytest.raises(ImageUpdateError):
            await resolve_image(client, "1.0.0", target="paas")


@pytest.mark.parametrize(("version", "target"), [
    ("latest", "runtime"), ("v1.2.3", "runtime"), ("1.2.3-rc.1", "runtime"),
    ("1.2.3/pull", "runtime"), ("1.2.3", "other"),
])
async def test_rejects_non_release_inputs_before_network(version, target):
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: pytest.fail("unexpected request"))) as client:
        with pytest.raises(ImageUpdateError):
            await resolve_image(client, version, target=target)


@pytest.mark.parametrize(("platform", "target", "action"), [
    ("docker", "runtime", "recreate"),
    ("ghcr", "runtime", "recreate"),
    ("compose-runtime", "runtime", "--layout root"),
    ("compose", "paas", "--layout caddy"),
    ("compose-paas", "paas", "--layout caddy"),
    ("fly", "paas", "fly deploy"),
    ("render", "paas", "Deploy a specific commit"),
    ("railway", "paas", "railway up --service"),
    ("koyeb", "paas", "koyeb services update"),
    ("cloudflare", None, "origin host"),
    ("unknown", None, "deployment owner"),
])
def test_uses_fixed_owner_actions_and_only_pinned_images(platform, target, action):
    assert image_target(platform) == target
    text = image_action(platform, "1.2.3", image=IMAGE)
    assert action.lower() in text.lower()
    if platform in {"render", "railway", "koyeb"}:
        assert image_action(platform, "1.2.3") == text
        assert "SwB v1.2.3 on GitHub" in text
    elif target:
        assert IMAGE in text
        assert "GHCR" in image_action(platform, "1.2.3")
    else:
        assert IMAGE not in text
    with pytest.raises(ImageUpdateError):
        image_action(platform, "1.2.3", image="ghcr.io/zhehanzhang/swb:latest")


@pytest.mark.parametrize(("platform", "variant", "args", "text"), [
    ("cloudflare", "cloudflare", {"product": "SwB"},
     "Update SwB on the origin host. Cloudflare Tunnel only routes traffic."),
    ("compose-runtime", "compose", {
        "provider": "Docker Compose",
        "command": "UV_NO_INSTALL_PROJECT=1 uv run --locked --no-dev "
                   f"python deploy/compose/update.py --layout root --version 1.2.3 --image {IMAGE}",
    }, f"On the Docker Compose host, run `UV_NO_INSTALL_PROJECT=1 uv run --locked --no-dev "
       f"python deploy/compose/update.py --layout root --version 1.2.3 --image {IMAGE}`."),
    ("docker", "docker", {"provider": "Docker", "product": "SwB", "image": IMAGE},
     f"On the Docker host, recreate SwB with `{IMAGE}` and its existing data mount."),
    ("fly", "fly", {"provider": "Fly.io", "command": f"fly deploy --app APP --image {IMAGE}"},
     f"From your Fly.io app configuration, run `fly deploy --app APP --image {IMAGE}`."),
    ("koyeb", "koyeb", {"product": "SwB", "version": "v1.2.3", "host": "GitHub",
                       "command": "koyeb services update APP/SERVICE --git-sha COMMIT"},
     "Run `koyeb services update APP/SERVICE --git-sha COMMIT` with the commit for SwB v1.2.3 on GitHub."),
    ("railway", "railway", {"product": "SwB", "version": "v1.2.3", "host": "GitHub",
                           "command": "railway up --service SERVICE"},
     "Run `railway up --service SERVICE` from a clean checkout of SwB v1.2.3 on GitHub to update your existing service."),
    ("render", "render", {"product": "SwB", "version": "v1.2.3", "host": "GitHub",
                         "provider": "Render", "button": "Deploy a specific commit"},
     "On Render, choose **Deploy a specific commit** and select the commit for SwB v1.2.3 on GitHub."),
    ("unknown", "unknownPlatform", {"product": "SwB"},
     "Ask the deployment owner to back up SwB and update it through its deployment system."),
])
def test_image_action_preserves_legacy_prose_and_exposes_literal_args(platform, variant, args, text):
    action = image_action_details(platform, "1.2.3", image=IMAGE)
    assert action.text == text
    assert action.key == f"server.update.action.{variant}"
    assert action.args == args
    assert image_action_details(platform, "1.2.3", image=IMAGE, locale="es").args == args


@pytest.fixture
def supervisor(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("compose_updater", ROOT / "deploy/compose/update.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "ROOT", tmp_path)
    return module


@pytest.fixture
def mock_compose(supervisor, monkeypatch):
    old = "1" * 64
    new = "2" * 64
    old_image = "sha256:" + "3" * 64
    new_image = "sha256:" + "4" * 64
    state = {"container": old, "version": "1.0.0", "image": old_image, "stop": False}
    calls = []
    data = {"Destination": "/data", "RW": True, "Type": "bind", "Source": "/test/data"}

    async def lookup(version, target):
        calls.append(("lookup", version, target))
        return IMAGE

    def engine(*command, stdin=None, stdout=None, timeout=0):
        calls.append(command)
        if command[0] == "compose":
            if "ps" in command:
                return state["container"].encode()
            if "config" in command:
                mount = {"target": "/data", "type": "bind", "source": state.get("different_mount", data["Source"])}
                if data["Type"] == "volume":
                    mount.update(type="volume", source="swb_data")
                return json.dumps({"services": {"switchboard": {"volumes": [mount]}},
                                   "volumes": {"swb_data": {"name": "persistent"}}}).encode()
            if "exec" in command:
                if command[-3:] == ("id", "-u", "switchboard"):
                    return b"10001"
                if command[-2] == "write":
                    state["receipt"] = json.loads(command[-1])
                    return b""
                assert False, command
            if "up" in command:
                path = Path(command[command.index("up") - 1])
                image = json.loads(path.read_bytes())["services"]["switchboard"]["image"]
                if image == IMAGE:
                    pin = json.loads(path.read_bytes())["services"]["switchboard"]["environment"]
                    assert pin["SWB_UPDATE_CANDIDATE"] == "1.2.3"
                    state.update(container=new, version=state.get("candidate_version", "1.2.3"), image=new_image, stop=False)
                else:
                    assert image.startswith("switchboard:rollback-")
                    state.update(container=old, version="1.0.0", image=old_image, stop=False)
                assert all(flag in command for flag in ("--no-deps", "--no-build", "--pull", "never"))
                return b""
        elif command[:2] == ("container", "inspect"):
            if command[3] == "{{json .Mounts}}":
                return json.dumps([data, {"Destination": "/config"}]).encode()
            return state["image"].encode()
        elif command[:2] == ("image", "inspect"):
            if command[3] == "{{json .RepoDigests}}":
                return json.dumps([] if state.get("missing_digest") else [IMAGE]).encode()
            return (new_image if command[-1] == IMAGE else old_image).encode()
        elif command[0] in {"pull", "tag"} or command[:2] == ("volume", "inspect"):
            return b""
        elif command[0] in {"start", "stop"}:
            state["stop"] = command[0] == "stop"
            return b""
        elif command[0] == "cp":
            assert state["stop"]
            if state.get("backup_error"):
                raise supervisor.HostUpdateError("backup failed")
            content = b"db state"
            with tarfile.open(fileobj=stdout, mode="w") as archive:
                entry = tarfile.TarInfo("example.db")
                entry.size = len(content)
                archive.addfile(entry, io.BytesIO(content))
            return b""
        elif command[0] == "run":
            if command[-2:] == ("-u", "switchboard"):
                return b"10001"
            assert state["stop"] and "--mount" in command and "--network" in command
            with tarfile.open(fileobj=stdin, mode="r") as archive:
                state["restored"] = archive.extractfile("example.db").read()
            return b""
        assert False, command

    def probe(self, expected=None):
        assert not state["stop"]
        if expected is not None and state["version"] != expected:
            raise supervisor.HostUpdateError("wrong candidate version")
        return state["version"]

    monkeypatch.setattr(supervisor, "docker", engine)
    monkeypatch.setattr(supervisor, "lookup", lookup)
    monkeypatch.setattr(supervisor.Compose, "probe", probe)
    return state, calls, data


@pytest.mark.parametrize(("layout", "target"), [("root", "runtime"), ("caddy", "paas")])
def test_compose_keeps_private_backups_and_uses_expected_target(supervisor, mock_compose, layout, target, capsys):
    state, calls, data = mock_compose
    if layout == "caddy":
        data.update(Type="volume", Name="persistent")
    compose = supervisor.Compose(layout)
    assert compose.target == target
    compose.update("1.2.3", IMAGE)
    assert calls[1] == ("lookup", "1.2.3", target)
    assert ("pull", IMAGE) in calls
    assert state["receipt"]["outcome"] == "applied"
    assert not compose.journal.exists()
    assert len(list(compose.state.glob("config.pre-*.tar"))) == 1
    (backup,) = compose.state.glob("data.pre-*.tar")
    assert backup.stat().st_mode & 0o077 == 0
    output = capsys.readouterr().out
    assert str(backup) in output and "switchboard:rollback-" in output
    stable = json.loads(compose.active.read_bytes())["services"]["switchboard"]
    assert stable["image"] == IMAGE and stable["environment"]["SWB_UPDATE_CANDIDATE"] == ""


def test_wrong_candidate_version_restores_previous_image_and_data(supervisor, mock_compose):
    state, calls, _ = mock_compose
    state["candidate_version"] = "1.2.2"
    compose = supervisor.Compose("root")
    with pytest.raises(supervisor.HostUpdateError, match="wrong candidate version"):
        compose.update("1.2.3", IMAGE)
    assert state["version"] == "1.0.0"
    assert state["restored"] == b"db state"
    assert state["receipt"]["outcome"] == "rolled_back"
    assert len(list(compose.state.glob("*.rejected.tar"))) == 1
    assert not compose.journal.exists()
    assert any(command[0] == "tag" for command in calls)


@pytest.mark.parametrize("failure", ["different_mount", "missing_digest", "request_digest"])
def test_compose_rejects_unsafe_candidates_before_stopping(supervisor, mock_compose, failure):
    state, calls, _ = mock_compose
    compose = supervisor.Compose("root")
    if failure == "different_mount":
        state[failure] = "/test/another"
    elif failure == "missing_digest":
        state[failure] = True
    image = "ghcr.io/zhehanzhang/swb@sha256:" + "0" * 64 if failure == "request_digest" else IMAGE
    with pytest.raises((supervisor.HostUpdateError, ImageUpdateError)):
        compose.update("1.2.3", image, watch=True)
    assert not any(command[0] == "stop" for command in calls)
    assert state["version"] == "1.0.0"
    assert state["receipt"]["outcome"] == "failed"


def test_backup_failure_restarts_original_container(supervisor, mock_compose):
    state, calls, _ = mock_compose
    state["backup_error"] = True
    compose = supervisor.Compose("root")
    with pytest.raises(supervisor.HostUpdateError, match="backup failed"):
        compose.update("1.2.3", IMAGE, watch=True)
    assert state["version"] == "1.0.0" and not state["stop"]
    assert state["receipt"]["outcome"] == "failed"
    assert not compose.journal.exists()
    assert not any("up" in command for command in calls)


def test_watcher_requires_owner_command_for_major_release(supervisor, mock_compose):
    state, calls, _ = mock_compose
    with pytest.raises(ImageUpdateError, match="major"):
        supervisor.Compose("root").update("2.0.0", IMAGE, watch=True)
    assert state["receipt"]["outcome"] == "failed"
    assert not any(command[0] in {"pull", "stop"} for command in calls)


def test_watcher_can_retry_a_temporarily_unavailable_artifact(supervisor, mock_compose, monkeypatch):
    state, calls, _ = mock_compose
    compose = supervisor.Compose("root")
    available_lookup = supervisor.lookup

    async def unavailable(*args):
        raise ImageUnavailable("not yet published")

    monkeypatch.setattr(supervisor, "lookup", unavailable)
    with pytest.raises(ImageUnavailable):
        compose.update("1.2.3", IMAGE, watch=True)
    assert not any(command[0] in {"pull", "stop"} for command in calls)
    assert "receipt" not in state

    monkeypatch.setattr(supervisor, "lookup", available_lookup)
    compose.update("1.2.3", IMAGE, watch=True)
    assert state["receipt"]["outcome"] == "applied"


def test_manual_preflight_failure_leaves_a_receipt(supervisor, mock_compose, monkeypatch):
    state, _, _ = mock_compose

    async def unavailable(*args):
        raise ImageUnavailable("not yet published")

    monkeypatch.setattr(supervisor, "lookup", unavailable)
    with pytest.raises(ImageUnavailable):
        supervisor.Compose("root").update("1.2.3", IMAGE)
    assert state["receipt"]["outcome"] == "failed"


def test_host_restart_recovers_an_interrupted_candidate(supervisor, mock_compose, monkeypatch):
    state, _, _ = mock_compose
    compose = supervisor.Compose("root")
    original = compose.probe

    def interrupted(expected=None):
        if expected == "1.2.3":
            raise KeyboardInterrupt
        return original(expected)

    monkeypatch.setattr(compose, "probe", interrupted)
    with pytest.raises(KeyboardInterrupt):
        compose.update("1.2.3", IMAGE, watch=True)
    interrupted_txn = json.loads(compose.journal.read_bytes())
    assert interrupted_txn["phase"] == "apply"
    recovered = supervisor.Compose("root")
    recovered.recover(interrupted_txn)
    assert not recovered.journal.exists()
    assert state["receipt"]["outcome"] == "rolled_back"
    assert state["restored"] == b"db state"
    assert state["version"] == "1.0.0"


def test_committed_compose_update_never_restores_stale_data(supervisor, mock_compose, monkeypatch):
    state, calls, _ = mock_compose
    compose = supervisor.Compose("root")

    def interrupted(*_):
        raise KeyboardInterrupt

    monkeypatch.setattr(compose, "finish", interrupted)
    with pytest.raises(KeyboardInterrupt):
        compose.update("1.2.3", IMAGE, watch=True)
    txn = json.loads(compose.journal.read_bytes())
    assert txn["phase"] == "commit"
    recovered = supervisor.Compose("root")
    state["container"] = "9" * 64
    state["image"] = txn["old_id"]
    calls.clear()
    with pytest.raises(supervisor.HostUpdateError, match="committed SwB container"):
        recovered.recover(txn)
    assert not any(command[0] == "stop" or command[0] == "run" for command in calls)
    assert "restored" not in state
