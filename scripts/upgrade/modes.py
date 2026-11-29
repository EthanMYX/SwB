"""Release artifacts and isolated server runtimes for the upgrade rehearsal."""

from __future__ import annotations

import http.client
import json
import os
import re
import secrets
import select
import shlex
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import tempfile
import time
import tomllib
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from threading import Thread

if __name__ != "__main__":
    from contracts import Failure as ModeError

ROOT = Path(__file__).resolve().parents[2]
MODULE = Path(__file__).resolve()
PACKAGE = "swb-one"
IMAGE = "ghcr.io/zhehanzhang/swb"
PHASES = ("baseline", "upgrade", "rollback")
VOLUME_KEYS = {"fly", "railway"}

FIXTURE_ENV = {
    "CAPY_API_KEY": "fixture-capy",
    "CAPY_API_KEY_SERVICE": "fixture-capy-service",
}

FIXTURE_STARTUP = """
import os
import sys

normal_server = os.path.basename(sys.argv[0]) == "swb" and sys.argv[1:2] in (["up"], ["serve"])
supervised_worker = sys.argv[0] == "-c" and os.environ.get("SWB_UPDATE_SUPERVISED") == "1"
if os.environ.get("SWB_UPGRADE_FIXTURES") and (normal_server or supervised_worker):
    try:
        import asyncio
        from pathlib import Path
        from integrations import install_fakes
        from switchboard.core import Switchboard

        original = Switchboard.__init__

        def with_fixtures(self, *args, **kwargs):
            original(self, *args, **kwargs)
            work = Path(os.environ["SWB_UPGRADE_FIXTURES"])
            asyncio.run(install_fakes(self, work))
            if os.environ.get("SWB_UPGRADE_CONTAINER"):
                for name in ("integration-fixture.json", "integration-receipts.jsonl"):
                    if (path := work / name).stat().st_uid == os.getuid():
                        path.chmod(0o666)

        Switchboard.__init__ = with_fixtures
    except Exception:
        os._exit(78)
"""


def _run(args, action: str, *, cwd: Path, env: dict[str, str], capture: bool = False, timeout: int = 300) -> str:
    try:
        result = subprocess.run(
            args, cwd=cwd, env=env, check=True, timeout=timeout, text=True,
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except subprocess.CalledProcessError as exc:
        raise ModeError(f"{action} failed (exit {exc.returncode})") from None
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ModeError(f"{action} failed ({type(exc).__name__})") from None
    return result.stdout or ""


def _relay(listener, address, family):
    class Handler(socketserver.BaseRequestHandler):
        def handle(self):
            with socket.socket(family, socket.SOCK_STREAM) as peer:
                try:
                    peer.connect(address)
                    endpoints = {self.request: peer, peer: self.request}
                    while endpoints:
                        readable, _, _ = select.select(endpoints, [], [])
                        for source in readable:
                            target = endpoints[source]
                            if data := source.recv(65536):
                                target.sendall(data)
                            else:
                                target.shutdown(socket.SHUT_WR)
                                del endpoints[source]
                except OSError:
                    return

    cls = socketserver.ThreadingUnixStreamServer if isinstance(listener, str) else socketserver.ThreadingTCPServer
    server = cls(listener, Handler)
    server.daemon_threads = True
    if isinstance(listener, str):
        os.chmod(listener, 0o666)
    return server


@contextmanager
def _forward(listener, address, family):
    with _relay(listener, address, family) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def _isolated(socket_path: str, port: int, env_file: str, *command: str) -> int:
    env = json.loads(Path(env_file).read_text(encoding="utf-8"))
    with _forward(socket_path, ("127.0.0.1", port), socket.AF_INET):
        with subprocess.Popen(command, stdin=subprocess.DEVNULL, env=env) as child:
            signal.signal(signal.SIGTERM, lambda *_: child.terminate() if child.poll() is None else None)
            return child.wait()


def _stop(process: subprocess.Popen) -> None:
    if process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()


class Install:
    """Keep each variant's config, public address and persistent storage across phases."""

    def __init__(self, mode: str, version: str, work: Path, check: Callable):
        if mode not in {"uvx", "pipx", "docker", "compose", "paas", "tunnel"}:
            raise ModeError("Unknown install mode")
        if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){2}(?:[a-z0-9.]+)?", version):
            raise ModeError("Invalid baseline version")
        self.mode = mode
        self.variants = ["fly", "render", "railway"] if mode == "paas" else [mode]
        self.version = version
        self._fixture_parent = Path(work).resolve()
        self.work = self._fixture_parent / f"install-{mode}"
        self.work.mkdir(mode=0o700, parents=True)
        home = self.work / "home"
        home.mkdir(mode=0o700)
        self.setup_code = secrets.token_hex(32)
        self._keys = {variant: secrets.token_hex(32) for variant in self.variants if variant not in VOLUME_KEYS}
        self._resources = ExitStack()
        self._check = check
        self._tag = "swb-upgrade-" + secrets.token_hex(6)
        self._ports: dict[str, int] = {}
        self._container_ports: dict[str, int] = {}
        self._paths: dict[str, Path] = {}
        self._images: dict[str, str] = {}
        self._baseline_image = f"{IMAGE}:{version}"
        self._baseline_spec = f"swb.one=={version}"
        self._uid = os.getuid() or 10001
        self._gid = os.getgid() or 10001
        self._active: tuple[str, str] | None = None
        self._prepared = False
        self._tool_env = {
            "PATH": os.environ.get("PATH", os.defpath), "HOME": str(home), "LANG": "C.UTF-8",
            "XDG_CONFIG_HOME": str(home / "config"), "XDG_DATA_HOME": str(home / "data"),
            "UV_CACHE_DIR": str(self.work / "uv-cache"), "UV_NO_CONFIG": "1",
            "PIP_CONFIG_FILE": os.devnull, "PIP_DISABLE_PIP_VERSION_CHECK": "1",
            "PIPX_HOME": str(self.work / "pipx"), "PIPX_BIN_DIR": str(self.work / "bin"),
            "PIPX_MAN_DIR": str(self.work / "man"),
        }
        self._docker_env = {k: os.environ[k] for k in (
            "HOME", "PATH", "DOCKER_CONFIG", "DOCKER_CONTEXT", "DOCKER_HOST",
            "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH", "XDG_RUNTIME_DIR",
        ) if k in os.environ}

    def __enter__(self) -> Install:
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def close(self) -> None:
        self._resources.close()

    def _step(self, name: str, action: Callable) -> None:
        completed = False

        def invoke():
            nonlocal completed
            result = action()
            completed = True
            return result

        self._check(name, invoke)
        if not completed:
            raise ModeError(f"{name} failed")

    def _tools(self, args, action: str, *, cwd: Path | None = None, capture: bool = False) -> str:
        return _run(args, action, cwd=cwd or self.work, env=self._tool_env, capture=capture)

    def _docker(self, args, action: str, *, env: dict[str, str] | None = None, capture: bool = False,
                timeout: int = 900) -> str:
        return _run(["docker", *args], action, cwd=self.work, env=env or self._docker_env,
                    capture=capture, timeout=timeout)

    def _cleanup(self, args) -> None:
        self._docker(args, "Docker cleanup", timeout=30)

    def _old_wheel(self) -> None:
        venv = self.work / "baseline-python"
        self.old_python = venv / "bin" / "python"
        self._tools(["uv", "venv", "--python", sys.executable, venv], "Create baseline Python environment")
        self._tools(["uv", "pip", "install", "--python", self.old_python, "--only-binary", PACKAGE,
                     self._baseline_spec], "Install baseline wheel from PyPI")

    def _build_wheel(self) -> None:
        self._tools(["npm", "ci", "--prefix", "web", "--no-audit", "--no-fund"], "Install web build dependencies", cwd=ROOT)
        self._tools(["npm", "run", "build", "--prefix", "web"], "Build web bundle", cwd=ROOT)
        dist = self.work / "dist"
        self._tools(["uv", "build", "--wheel", "--python", sys.executable, "--out-dir", dist],
                    "Build candidate wheel", cwd=ROOT)
        wheels = list(dist.glob("swb_one-*.whl"))
        if len(wheels) != 1:
            raise ModeError("Expected one candidate SwB wheel")
        self._wheel = wheels[0]

    def _uvx(self, phase: str, *, offline: bool = False) -> list[str]:
        spec = str(self._wheel) if phase == "upgrade" else self._baseline_spec
        return ["uvx", *(["--offline"] if offline else []), "--python", sys.executable, "--from", spec, "swb"]

    def _prepare_local(self) -> None:
        self._namespace = [
            "/usr/bin/unshare", "--user", "--map-root-user", "--net", "/bin/sh", "-ec",
            '/usr/sbin/ip link set lo up; exec "$@"', "--",
        ]
        try:
            self._tools([*self._namespace, "/usr/bin/true"], "Enable unprivileged network namespace")
        except ModeError:
            self._namespace = [
                "/usr/bin/sudo", "-n", "/usr/bin/unshare", "--net", "/bin/sh", "-ec",
                '/usr/sbin/ip link set lo up; uid=$1; gid=$2; shift 2; '
                'exec /usr/bin/setpriv --reuid "$uid" --regid "$gid" --clear-groups --no-new-privs -- "$@"',
                "--", str(self._uid), str(self._gid),
            ]
            self._tools([*self._namespace, "/usr/bin/true"], "Enable isolated network with noninteractive sudo")
        if self.mode == "pipx":
            self._tools(["pipx", "install", "--python", sys.executable, f"--pip-args=--only-binary={PACKAGE}",
                         self._baseline_spec], "Install baseline with pipx")
        else:
            for phase in ("baseline", "upgrade"):
                self._tools([*self._uvx(phase), "--version"], "Cache the uvx release environment")
            archive = self.work / "uv-cache" / "archive-v0"
            sites = sorted(path.parent for path in archive.glob("*/lib/python*/site-packages/switchboard")
                           if (path / "__init__.py").is_file())
            if not sites:
                raise ModeError("Expected SwB site-packages inside the isolated uvx cache")
            for path in sites:
                self._fixture_loader(path)

    def _pipx_change(self, phase: str) -> None:
        if phase == "upgrade":
            constraint = self.work / "candidate-constraint.txt"
            constraint.write_text(f"{PACKAGE} @ {self._wheel.as_uri()}\n", encoding="utf-8")
            args = shlex.join(["--force-reinstall", f"--only-binary={PACKAGE}", "--constraint", str(constraint)])
            self._tools(["pipx", "upgrade", PACKAGE, f"--pip-args={args}"],
                        "Run pipx upgrade against the candidate wheel")
            script = (
                "import json, sys; from importlib.metadata import distribution; "
                'assert json.loads(distribution("swb-one").read_text("direct_url.json"))["url"] == sys.argv[1]'
            )
            self._tools([self._pipx_python(), "-I", "-c", script, self._wheel.as_uri()],
                        "Verify candidate wheel in pipx")
        wheel = str(self._wheel) if phase == "upgrade" else self._baseline_spec
        self._tools(["pipx", "install", "--force", "--python", sys.executable,
                     f"--pip-args=--only-binary={PACKAGE}", wheel],
                    "Reinstall in the existing pipx environment")

    def _pipx_python(self) -> Path:
        return self.work / "pipx" / "venvs" / PACKAGE / "bin" / "python"

    def _pipx_fixture_loader(self) -> None:
        site = Path(self._tools([self._pipx_python(), "-I", "-c",
                                "import sysconfig; print(sysconfig.get_path('purelib'))"],
                               "Find the isolated pipx site-packages", capture=True).strip())
        self._fixture_loader(site)

    def _fixture_loader(self, site: Path) -> None:
        site = site.resolve()
        if not site.is_dir() or not site.is_relative_to(self.work):
            raise ModeError("Expected site-packages inside the isolated installer")
        (site / "swb_upgrade_fixture.pth").write_text(f"{self.work / 'startup'}\n{MODULE.parent}\n", encoding="utf-8")

    def _build_image(self, target: str) -> str:
        tag = f"{self._tag}:{target}"
        args = ["--build-arg", f"APP_UID={self._uid}"] if target == "runtime" else []
        self._docker(["build", "--tag", tag, "--target", target, *args, str(ROOT)],
                     "Build candidate container image")
        self._resources.callback(self._cleanup, ["image", "rm", tag])
        return tag

    def _paas_settings(self) -> None:
        try:
            fly = tomllib.loads((ROOT / "fly.toml").read_text())
            render = json.loads(self._tools(
                [self.old_python, "-I", "-c", "import json,sys,yaml; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))",
                 ROOT / "render.yaml"], "Read Render blueprint", capture=True,
            ))["services"][0]
            railway = json.loads((ROOT / "railway.json").read_text())
            railway_env = dict(line.split("=", 1) for line in
                               (ROOT / ".railway" / "template.env.example").read_text().splitlines() if "=" in line)
            render_env = {item["key"]: item for item in render["envVars"]}
            if not (
                fly["mounts"]["destination"] == fly["env"]["SWB_DATA_DIR"] == "/data"
                and fly["env"]["SWB_DEPLOY_PLATFORM"] == "fly"
                and fly["build"]["build-target"] == "paas"
                and any(check["path"] == "/healthz" for check in fly["http_service"]["checks"])
                and render["runtime"] == "docker" and render["numInstances"] == 1
                and render["disk"]["mountPath"] == render_env["SWB_DATA_DIR"]["value"] == "/data"
                and render_env["SWB_DEPLOY_PLATFORM"]["value"] == "render"
                and render_env["SWB_SETUP_CODE"]["generateValue"] and render_env["SWB_KEY_OWNER"]["generateValue"]
                and render["healthCheckPath"] == "/healthz"
                and railway["build"]["builder"] == "DOCKERFILE"
                and railway["deploy"]["requiredMountPath"] == railway_env["SWB_DATA_DIR"] == "/data"
                and railway["deploy"]["healthcheckPath"] == "/healthz" and railway["deploy"]["numReplicas"] == 1
                and railway_env["SWB_DEPLOY_PLATFORM"] == "railway"
            ):
                raise ModeError("PaaS state or startup contract changed")
            port = int(fly["env"]["PORT"])
            if port != fly["http_service"]["internal_port"]:
                raise ModeError("Fly service and runtime port differ")
            self._container_ports.update(fly=port, render=10000, railway=int(railway_env["PORT"]))
        except (KeyError, ValueError, TypeError, IndexError, OSError):
            raise ModeError("Could not read the PaaS deployment templates") from None

    def _prepare_containers(self) -> None:
        self._docker(["pull", self._baseline_image], "Pull baseline image from GHCR")
        if self.mode == "paas":
            self._step("Read Fly, Render and Railway runtime settings", self._paas_settings)
            candidate = self._build_image("paas")
            for variant in self.variants:
                self._images[variant] = candidate
                volume = self._volume(variant)
                self._docker(["volume", "create", volume], "Create isolated persistent volume")
                self._resources.callback(self._cleanup, ["volume", "rm", volume])
        else:
            self._images[self.mode] = self._build_image("runtime")
            self._container_ports[self.mode] = 8000

    def _volume(self, variant: str) -> str:
        return f"{self._tag}-{variant}-data"

    def _container(self, variant: str) -> str:
        return f"{self._tag}-{variant}"

    def _prepare_instances(self) -> None:
        relay_root = Path(self._resources.enter_context(tempfile.TemporaryDirectory(prefix="swb-upgrade-")))
        startup = self.work / "startup"
        startup.mkdir()
        (startup / "sitecustomize.py").write_text(FIXTURE_STARTUP, encoding="utf-8")
        for variant in self.variants:
            relay = relay_root / variant
            relay.mkdir()
            relay.chmod(0o733)
            self._paths[variant] = relay
            socket_path = str(relay / "service.sock")
            proxy = self._resources.enter_context(_forward(("127.0.0.1", 0), socket_path, socket.AF_UNIX))
            self._ports[variant] = proxy.server_address[1]
            instance = self.work / variant
            (instance / "config").mkdir(parents=True)
            config = {
                "version": 2,
                "blocks": {
                    "mcp": {"use": "mcp"},
                    "webhook": {"use": "webhook"},
                    "capy": {"use": "capy", "api_base": "http://127.0.0.1:1"},
                    "claude-routine": {"use": "claude-routine"},
                    "grok-routine": {"use": "grok-routine"},
                    "github": {"use": "github"},
                    "discord": {"use": "discord", "connect": False, "application_id": "123456789",
                                "spaces": {"fixture": {"owner_ids": ["123456789"]}}},
                    "telegram": {"use": "telegram", "connect": False,
                                 "spaces": {"fixture": {"owner_ids": [123456789]}}},
                    "slack": {"use": "slack", "workspaces": {
                        "fixture": {"team_id": "T12345678", "intake": "none", "identities": {
                            "bot": {"token_env": "SLACK_BOT_TOKEN"},
                        }},
                    }},
                },
            }
            (instance / "config" / "switchboard.yaml").write_text(json.dumps(config), encoding="utf-8")
            if self.mode in {"compose", "docker"}:
                data = instance / "data"
                data.mkdir(mode=0o700)
                if os.getuid() == 0:
                    os.chown(data, self._uid, self._gid)
                shutil.copyfile(ROOT / "compose.yaml", instance / "compose.yaml")
                self._write_env(instance / ".env", {
                    **self._container_env(variant), "SWB_UID": str(self._uid),
                    "SWB_PORT": str(self._ports[variant]), "SWB_BIND": "127.0.0.1",
                })
            elif self.mode in {"uvx", "pipx"}:
                env = self._local_env(variant)
                env_file = instance / "runtime.json"
                env_file.touch(mode=0o600, exist_ok=False)
                env_file.write_text(json.dumps(env), encoding="utf-8")

    def prepare(self) -> None:
        if self._prepared:
            raise ModeError("Install is already prepared")
        if self.mode == "tunnel":
            self.tunnel()
        else:
            self._step("Install baseline wheel from PyPI", self._old_wheel)
            if self.mode in {"uvx", "pipx"}:
                self._step("Build candidate wheel from checkout", self._build_wheel)
                self._step("Prepare local installer and isolated network", self._prepare_local)
            else:
                self._step("Prepare baseline and candidate container images", self._prepare_containers)
            self._step("Prepare isolated configuration and loopback ingress", self._prepare_instances)
        self._prepared = True

    def _loopback(self, variant: str) -> str:
        return f"http://127.0.0.1:{self._ports[variant]}"

    def public_origin(self, variant: str) -> str:
        return self._loopback(variant)

    def owner_key(self, variant: str, phase: str) -> str:
        if variant in self._keys:
            return self._keys[variant]
        if (variant, phase) != self._active:
            raise ModeError("Read the volume owner key while the server is running")
        key = self._docker(["exec", self._container(variant), "cat", "/data/owner-key"],
                           "Read the generated volume owner key", capture=True).strip()
        if not re.fullmatch(r"[a-f0-9]{64}", key):
            raise ModeError("The generated volume owner key has an unexpected format")
        return key

    def _server_env(self, variant: str) -> dict[str, str]:
        env = {**FIXTURE_ENV, "SWB_SETUP_CODE": self.setup_code, "SWB_PUBLIC_URL": self._loopback(variant)}
        if variant not in VOLUME_KEYS:
            env["SWB_KEY_OWNER"] = self._keys[variant]
        return env

    @staticmethod
    def _write_env(path: Path, values: dict[str, str]) -> None:
        path.touch(mode=0o600, exist_ok=False)
        path.write_text("".join(f"{key}={value}\n" for key, value in values.items()), encoding="utf-8")

    def _fixture_work(self, variant: str) -> Path:
        work = self._fixture_parent / f"{variant}-fixtures"
        work.mkdir(mode=0o700, exist_ok=True)
        return work

    def _local_env(self, variant: str) -> dict[str, str]:
        cwd = self.work / variant
        return {
            **self._tool_env, **self._server_env(variant),
            "PORT": str(self._ports[variant]), "SWB_HOST": "127.0.0.1", "SWB_DATA_DIR": str(cwd / "data"),
            "PYTHONPATH": os.pathsep.join(map(str, (self.work / "startup", MODULE.parent))),
            "SWB_UPGRADE_FIXTURES": str(self._fixture_parent / f"{variant}-fixtures"),
        }

    @contextmanager
    def _local(self, variant: str, phase: str) -> Iterator[Callable]:
        if self.mode == "pipx":
            if phase != "baseline":
                self._step(f"pipx {phase} in place", lambda: self._pipx_change(phase))
            self._pipx_fixture_loader()
            command = [str(self.work / "bin" / "swb")]
        else:
            command = self._uvx(phase, offline=True)
        cwd = self.work / variant
        self._fixture_work(variant)
        socket_path = self._paths[variant] / "service.sock"
        try:
            process = subprocess.Popen([
                *self._namespace, sys.executable, "-I", MODULE, "_isolated", socket_path,
                str(self._ports[variant]), cwd / "runtime.json", *command, "up",
            ], cwd=cwd, env=self._tool_env, start_new_session=True, stdin=subprocess.DEVNULL,
               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as exc:
            raise ModeError(f"Could not launch isolated local server ({type(exc).__name__})") from None
        try:
            yield process.poll
        finally:
            try:
                _stop(process)
            finally:
                socket_path.unlink(missing_ok=True)

    def _compose_model(self, cwd: Path, *, profile: bool = False, resolve_env: bool = False) -> tuple[list[str], dict]:
        prefix = ["compose", "--project-name", self._tag, "--env-file", cwd / ".env"]
        args = ["--profile", "tunnel"] if profile else []
        rendered = self._docker(
            [*prefix, "-f", cwd / "compose.yaml", *args, "config", "--format", "json",
             *([] if resolve_env else ["--no-env-resolution"])],
            "Render isolated Compose configuration", capture=True,
        )
        try:
            return prefix, json.loads(rendered)
        except ValueError:
            raise ModeError("Compose did not return a service model") from None

    def _compose_command(self, variant: str, image: str, mounts: list[str]) -> list[str]:
        cwd = self.work / variant
        prefix, model = self._compose_model(cwd)
        try:
            service = model["services"]["switchboard"]
            if (service["build"]["target"] != "runtime"
                    or service["build"]["args"]["APP_UID"] != str(self._uid)
                    or service["environment"]["SWB_COMPOSE_ORIGIN"] != self._loopback(variant)
                    or not self._compose_port(service, self._ports[variant])
                    or not self._compose_storage(cwd, service)):
                raise ModeError("Compose runtime, origin or bind mounts changed")
        except (KeyError, TypeError):
            raise ModeError("Compose template did not produce the switchboard service") from None
        for key in ("build", "ports", "networks"):
            service.pop(key, None)
        service.update(image=image, container_name=self._container(variant), network_mode="none",
                       logging={"driver": "none"}, restart="no", user=f"{self._uid}:{self._gid}")
        service["volumes"].extend(mounts)
        compose = cwd / "compose.isolated.json"
        compose.write_text(json.dumps({"services": {"switchboard": service}}), encoding="utf-8")
        return [*prefix, "-f", compose]

    @staticmethod
    def _compose_port(service: dict, port: int) -> bool:
        return any(mapping["target"] == 8000 and str(mapping["published"]) == str(port)
                   and mapping["host_ip"] == "127.0.0.1" and mapping["protocol"] == "tcp"
                   for mapping in service["ports"])

    @staticmethod
    def _compose_storage(cwd: Path, service: dict, *, env_resolved: bool = False) -> bool:
        storage = {(mount.get("source"), mount.get("target"), bool(mount.get("read_only")))
                   for mount in service["volumes"] if mount.get("type") == "bind"}
        env_files = [item["path"] for item in service.get("env_file", [])]
        return (env_resolved or env_files == [str(cwd / ".env")]) and len(service["volumes"]) == 2 and storage == {
            (str(cwd / "data"), "/data", False),
            (str(cwd / "config"), "/config", True),
        }

    def _container_env(self, variant: str) -> dict[str, str]:
        return {
            **self._server_env(variant), "SWB_DATA_DIR": "/data", "SWB_CONFIG": "/config/switchboard.yaml",
            "PYTHONPATH": "/harness/startup:/harness/support",
            "SWB_UPGRADE_FIXTURES": "/fixture", "SWB_UPGRADE_CONTAINER": "1",
        }

    @contextmanager
    def _container_server(self, variant: str, phase: str) -> Iterator[Callable]:
        name = self._container(variant)
        port = str(self._container_ports[variant])
        image = self._images[variant] if phase == "upgrade" else self._baseline_image
        fixture = self._fixture_work(variant)
        fixture.chmod(0o777)
        mounts = [f"{MODULE.parent}:/harness/support:ro",
                  f"{self.work / 'startup'}:/harness/startup:ro", f"{self._paths[variant]}:/relay",
                  f"{fixture}:/fixture"]
        prefix = None
        if self.mode in {"compose", "docker"}:
            prefix = self._compose_command(variant, image, mounts)
        else:
            mounts += [f"{self.work / variant / 'config'}:/config:ro", f"{self._volume(variant)}:/data"]
        started = False
        relay = None
        socket_path = self._paths[variant] / "service.sock"
        try:
            if prefix:
                self._docker([*prefix, "up", "--detach", "--no-build", "--pull", "never"], "Launch isolated Compose server")
            else:
                env = {**self._container_env(variant), "PORT": port, "SWB_DEPLOY_PLATFORM": variant}
                self._docker(
                    ["run", "-d", "--name", name, "--pull", "never", "--network", "none", "--log-driver", "none",
                     *[arg for mount in mounts for arg in ("-v", mount)],
                     *[arg for key in env for arg in ("--env", key)], image], "Launch isolated PaaS server",
                    env={**self._docker_env, **env},
                )
            started = True
            try:
                relay = subprocess.Popen(
                    ["docker", "exec", name, "python", "-I", "/harness/support/modes.py", "_relay",
                     "/relay/service.sock", port],
                    cwd=self.work, env=self._docker_env, start_new_session=True, stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
            except OSError as exc:
                raise ModeError(f"Could not launch isolated container ingress relay ({type(exc).__name__})") from None
            yield relay.poll
        finally:
            try:
                if prefix:
                    self._docker([*prefix, "down", "--timeout", "10"], "Stop isolated Compose server")
                elif started:
                    try:
                        self._docker(["stop", "--time", "10", name], "Stop isolated PaaS server")
                    finally:
                        self._docker(["rm", "-f", name], "Remove isolated PaaS server")
            finally:
                if relay is not None:
                    _stop(relay)
                socket_path.unlink(missing_ok=True)

    def _ready(self, variant: str, phase: str, exited: Callable) -> None:
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and exited() is None:
            conn = http.client.HTTPConnection("127.0.0.1", self._ports[variant], timeout=1)
            try:
                conn.request("GET", "/healthz")
                reply = conn.getresponse()
                if reply.status == 200:
                    health = json.load(reply)
                    if phase != "upgrade" and health.get("version") != self.version:
                        raise ModeError("Server did not boot the baseline release")
                    if health.get("version"):
                        return
            except (OSError, http.client.HTTPException, ValueError):
                pass
            finally:
                conn.close()
            time.sleep(0.1)
        code = exited()
        raise ModeError("Isolated server did not become ready" if code is None
                        else f"Isolated server stopped before readiness (exit {code})")

    @contextmanager
    def server(self, variant: str, phase: str) -> Iterator[str]:
        if (not self._prepared or self.mode == "tunnel" or variant not in self.variants
                or phase not in PHASES or self._active is not None):
            raise ModeError("Server requires a prepared, inactive install and valid variant and phase")
        launch = self._local if self.mode in {"uvx", "pipx"} else self._container_server
        with launch(variant, phase) as exited:
            self._ready(variant, phase, exited)
            self._active = (variant, phase)
            try:
                yield self._loopback(variant)
            finally:
                self._active = None

    def tunnel(self) -> None:
        if self.mode != "tunnel":
            raise ModeError("Tunnel check requires tunnel install mode")
        for prefix, port in (("SWB", 18870), ("SWITCHBOARD", 18871)):
            def verify():
                cwd = self.work / prefix
                cwd.mkdir()
                shutil.copyfile(ROOT / "compose.yaml", cwd / "compose.yaml")
                token = "upgrade-fixture-tunnel"
                public = "https://upgrade.example.test"
                self._write_env(cwd / ".env", {
                    f"{prefix}_PORT": str(port), f"{prefix}_BIND": "127.0.0.1",
                    f"{prefix}_UID": str(self._uid), f"{prefix}_PUBLIC_URL": public,
                    "TUNNEL_TOKEN": token,
                })
                _, ordinary = self._compose_model(cwd, resolve_env=True)
                _, tunneled = self._compose_model(cwd, profile=True, resolve_env=True)
                try:
                    app = ordinary["services"]["switchboard"]
                    services = tunneled["services"]
                    connector = services["cloudflared"]
                    if not (
                        set(ordinary["services"]) == {"switchboard"} and app == services["switchboard"]
                        and connector["image"].startswith("cloudflare/cloudflared:")
                        and connector["profiles"] == ["tunnel"]
                        and connector["command"] == ["tunnel", "--no-autoupdate", "run"]
                        and "switchboard" in connector["depends_on"]
                        and set(connector["networks"]) & set(app["networks"])
                        and connector["environment"]["TUNNEL_TOKEN"] == token
                        and app["environment"]["PORT"] == "8000"
                        and app["environment"]["SWB_COMPOSE_ORIGIN"] == f"http://127.0.0.1:{port}"
                        and app["environment"][f"{prefix}_PUBLIC_URL"] == public
                        and app["build"]["args"]["APP_UID"] == str(self._uid)
                        and self._compose_port(app, port)
                        and self._compose_storage(cwd, app, env_resolved=True)
                    ):
                        raise ModeError("Compose tunnel routing or application configuration changed")
                except (KeyError, TypeError):
                    raise ModeError("Compose tunnel configuration is incomplete") from None
                return "Compose config only; no connector started"

            self._step(f"Cloudflare tunnel profile with {prefix}_ variables", verify)


if __name__ == "__main__":
    action, socket_path, port, *command = sys.argv[1:]
    if action == "_isolated":
        raise SystemExit(_isolated(socket_path, int(port), *command))
    if action == "_relay":
        with _relay(socket_path, ("127.0.0.1", int(port)), socket.AF_INET) as relay:
            relay.serve_forever()
