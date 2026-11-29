from __future__ import annotations

import argparse
import asyncio
import fcntl
import json
import os
import re
import subprocess
import sys
import tarfile
import time
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))

from switchboard.update_images import ImageUnavailable, ImageUpdateError, is_official_image, resolve_image


_PROBE = """
import json, os, urllib.request
from pathlib import Path
from switchboard import USER_AGENT
from switchboard.config import load_config

assert load_config().data_dir.resolve() == Path("/data")
url = "http://127.0.0.1:" + os.getenv("PORT", "8000") + "/healthz"
with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=4) as response:
    print(json.dumps(json.load(response)))
"""
_STATE = """
import json, os, stat, sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from switchboard import installed_version
from switchboard.config import load_config

path = Path("/data/.updates")
if sys.argv[1] == "read" and (os.getenv("SWB_UPDATE_IMAGE_SUPERVISED") != "1" or not path.exists()):
    print("{}")
    sys.exit()
assert load_config().data_dir.resolve() == path.parent
path.mkdir(mode=0o700, exist_ok=True)
assert not path.is_symlink() and path.stat().st_mode & 0o077 == 0
if sys.argv[1] == "read":
    updates = {}
    for name in ("request.json", "result.json"):
        try:
            with os.fdopen(os.open(path / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as file:
                assert stat.S_ISREG(os.fstat(file.fileno()).st_mode)
                value = json.loads(file.read(4097))
                if isinstance(value, dict):
                    updates[name] = value
        except FileNotFoundError:
            continue
    request = updates.get("request.json", {})
    result = updates.get("result.json", {})
    print(json.dumps({} if request.get("version") == result.get("version") else request))
else:
    receipt = json.loads(sys.argv[2])
    if receipt["outcome"] == "failed" and receipt["version"] == installed_version():
        sys.exit()
    with NamedTemporaryFile(dir=path, delete=False) as file:
        file.write(sys.argv[2].encode("ascii"))
        file.flush()
        os.fsync(file.fileno())
        os.replace(file.name, path / "result.json")
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
"""
_RESTORE = """
import shutil, sys, tarfile
from pathlib import Path
from tempfile import TemporaryDirectory, TemporaryFile

def safe(member, target):
    checked = tarfile.data_filter(member, target)
    return checked.replace(uid=member.uid, gid=member.gid, uname=None, gname=None, mode=member.mode & 0o777, deep=False)

with TemporaryFile() as archive:
    shutil.copyfileobj(sys.stdin.buffer, archive)
    archive.seek(0)
    with tarfile.open(fileobj=archive) as data, TemporaryDirectory() as staging:
        data.extractall(staging, filter=safe)
        root = Path("/data")
        for existing in root.iterdir():
            if existing.is_dir() and not existing.is_symlink():
                shutil.rmtree(existing)
            else:
                existing.unlink()
        data.extractall(root, filter=safe)
"""


class HostUpdateError(Exception):
    pass


def save(path: Path, value: dict) -> None:
    with NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as file:
        temp = Path(file.name)
        try:
            json.dump(value, file)
            file.flush()
            os.fsync(file.fileno())
            temp.replace(path)
            fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            temp.unlink(missing_ok=True)


def docker(*args: str, stdin=None, stdout=subprocess.PIPE, timeout: int = 60) -> bytes:
    try:
        return subprocess.run(
            ["docker", *args], stdin=stdin, stdout=stdout, stderr=subprocess.DEVNULL,
            timeout=timeout, check=True,
        ).stdout
    except (subprocess.SubprocessError, OSError):
        raise HostUpdateError(f"Docker {args[0]} failed.") from None


class Compose:
    def __init__(self, layout: str):
        base = ROOT if layout == "root" else ROOT / "deploy" / "compose"
        self.target = "runtime" if layout == "root" else "paas"
        self.state = ROOT / "deploy" / "local" / "image-updates" / layout
        self.state.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.state.is_symlink() or self.state.stat().st_mode & 0o077:
            raise HostUpdateError("Use a private host update directory.")
        self.active = self.state / "active.yaml"
        self.pending = self.state / "pending.yaml"
        self.journal = self.state / "transaction.json"
        overrides = [path for path in (base / "compose.override.yaml", base / "compose.override.yml") if path.is_file()]
        if len(overrides) > 1:
            raise HostUpdateError("Keep one Compose override file.")
        self.args = ["compose", "--project-directory", str(base), "--file", str(base / "compose.yaml")]
        for path in overrides:
            self.args += ["--file", str(path)]

    def run(self, *args: str, overlay: Path | None = None, timeout: int = 60) -> bytes:
        files = self.active if overlay is None else overlay
        return docker(*self.args, *(["--file", str(files)] if files.exists() else []), *args, timeout=timeout)

    def container(self, *, required: bool = True) -> str | None:
        ids = self.run("ps", "--all", "--quiet", "switchboard").decode().split()
        if not ids and not required:
            return None
        if len(ids) != 1 or not re.fullmatch(r"[0-9a-f]{64}", ids[0]):
            raise HostUpdateError("Expected exactly one existing SwB Compose container.")
        return ids[0]

    def exec(self, script: str, *args: str) -> bytes:
        return self.run("exec", "-T", "--user", "switchboard", "switchboard", "python", "-c", script, *args, timeout=15)

    def probe(self, expected: str | None = None) -> str:
        deadline = time.monotonic() + 90
        while True:
            try:
                health = json.loads(self.exec(_PROBE))
                if (
                    health.get("status") == "ok"
                    and isinstance(version := health.get("version"), str)
                    and (expected is None or expected == version)
                ):
                    return version
            except (HostUpdateError, ValueError, AttributeError):
                pass
            if time.monotonic() >= deadline:
                raise HostUpdateError("SwB did not report the expected healthy version.")
            time.sleep(2)

    def overlay(self, path: Path, image: str, candidate: str = "") -> None:
        save(path, {"services": {"switchboard": {
            "image": image, "pull_policy": "never", "environment": {"SWB_UPDATE_CANDIDATE": candidate},
        }}})

    def up(self, overlay: Path) -> str:
        self.run("up", "-d", "--no-deps", "--no-build", "--pull", "never", "switchboard",
                 overlay=overlay, timeout=180)
        return self.container()

    def receipt(self, txn: dict, outcome: str) -> None:
        self.exec(_STATE, "write", json.dumps({
            "version": txn["version"],
            "outcome": outcome,
            "reason": {"applied": "healthy_version", "rolled_back": "candidate_failed", "failed": "host_preflight"}[outcome],
        }))

    def failed_receipt(self, version: str) -> None:
        try:
            self.receipt({"version": version}, "failed")
        except HostUpdateError:
            pass

    def check_mount(self, overlay: Path, current: dict) -> None:
        config = json.loads(self.run("config", "--format", "json", overlay=overlay))
        service = config["services"]["switchboard"]
        volumes = service.get("volumes", [])
        if service.get("privileged") or any(
            Path(entry.get(field, "")).name == "docker.sock"
            for entry in volumes for field in ("source", "target")
        ):
            raise HostUpdateError("Keep Docker management on the host.")
        mounts = [entry for entry in volumes if entry.get("target") == "/data"]
        if len(mounts) != 1 or mounts[0].get("read_only"):
            raise HostUpdateError("Keep one writable /data mount.")
        mount = mounts[0]
        name = mount.get("source")
        if mount["type"] == "volume":
            name = config["volumes"][name]["name"]
        if (mount["type"], name) != (current["Type"], current.get("Name", current["Source"])):
            raise HostUpdateError("The candidate would replace the current /data mount.")

    def finish(self, txn: dict) -> None:
        self.overlay(self.active, txn["image"])
        self.receipt(txn, "applied")
        self.journal.unlink(missing_ok=True)
        print(f"SwB {txn['version']} is healthy.", flush=True)

    def recover(self, txn: dict) -> None:
        current = self.container(required=False)
        if txn["phase"] == "commit":
            if current is None or image_id(current, container=True) != txn["new_id"]:
                raise HostUpdateError("Restore the committed SwB container before resuming updates.")
            self.finish(txn)
            return
        if txn["phase"] == "prepare" and current == txn["old_container"]:
            docker("start", current)
            self.probe(txn["old_version"])
            self.failed_receipt(txn["version"])
        else:
            if current:
                docker("stop", "--time", "30", current)
                if current != txn["old_container"]:
                    backup(current, "/data/.", Path(txn["backup"]).with_suffix(".rejected.tar"))
            mount = txn["mount"]
            source = mount.get("Name", mount["Source"])
            if mount["Type"] == "volume":
                docker("volume", "inspect", "--format", "{{.Name}}", source)
            if image_id(txn["rollback"]) != txn["old_id"]:
                raise HostUpdateError("The retained rollback image changed.")
            with Path(txn["backup"]).open("rb") as archive:
                docker("run", "--rm", "--pull", "never", "--interactive", "--network", "none", "--user", "0",
                       "--mount", f"type={mount['Type']},source={source},target=/data",
                       "--entrypoint", "python", txn["old_id"],
                       "-c", _RESTORE, stdin=archive, timeout=600)
            self.overlay(self.active, txn["rollback"])
            restored = self.up(self.active)
            if image_id(restored, container=True) != txn["old_id"]:
                raise HostUpdateError("The rollback container does not match the retained image.")
            self.probe(txn["old_version"])
            self.receipt(txn, "rolled_back")
            print(f"Restored {txn['rollback']} and {txn['backup']}.", flush=True)
        self.journal.unlink(missing_ok=True)

    def update(self, version: str, image: str | None, *, watch: bool = False) -> None:
        previous = self.container()
        txn = None
        try:
            if image is not None and not is_official_image(image):
                raise ImageUpdateError("Use an official SwB image digest.")
            official = asyncio.run(lookup(version, self.target))
            if image is not None and official != image:
                raise ImageUpdateError("The requested digest differs from the official SwB image.")
            old_version = self.probe()
            old = numeric_version(old_version.split("+", 1)[0])
            new = numeric_version(version)
            if new <= old:
                raise ImageUpdateError("Choose a release newer than the current SwB version.")
            if watch and new[0] != old[0]:
                raise ImageUpdateError("Run the host update command for a major SwB release.")
            mounts = json.loads(docker("container", "inspect", "--format", "{{json .Mounts}}", previous))
            data = [mount for mount in mounts if mount["Destination"] == "/data"]
            if len(data) != 1 or not data[0]["RW"] or data[0]["Type"] not in {"bind", "volume"}:
                raise HostUpdateError("SwB needs a writable persistent mount at /data.")
            source = data[0].get("Name", data[0]["Source"])
            if any(character in source for character in ',"'):
                raise HostUpdateError("Use a data mount path that Docker can safely restore.")
            self.overlay(self.pending, official, version)
            self.check_mount(self.pending, data[0])
            docker("pull", official, timeout=600)
            digests = json.loads(docker("image", "inspect", "--format", "{{json .RepoDigests}}", official))
            if not isinstance(digests, list) or official not in digests:
                raise HostUpdateError("Docker did not retain the pinned GHCR digest.")
            old_id = image_id(previous, container=True)
            new_id = image_id(official)
            old_uid = self.run("exec", "-T", "switchboard", "id", "-u", "switchboard").strip()
            new_uid = docker("run", "--rm", "--pull", "never", "--network", "none", "--entrypoint", "id",
                             official, "-u", "switchboard").strip()
            if not old_uid.isdigit() or old_uid != new_uid:
                raise HostUpdateError("The official image uses a different SwB user ID.")
            rollback = f"switchboard:rollback-{old_id[7:19]}"
            docker("tag", old_id, rollback)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            archive = self.state / f"data.pre-{stamp}.tar"
            txn = {"phase": "prepare", "version": version, "image": official, "new_id": new_id,
                   "old_version": old_version, "old_id": old_id, "old_container": previous,
                   "rollback": rollback, "backup": str(archive), "mount": data[0]}
            save(self.journal, txn)
            docker("stop", "--time", "30", previous)
            backup(previous, "/data/.", archive)
            print(f"Retained rollback image {rollback} and data backup {archive}.", flush=True)
            if any(mount["Destination"] == "/config" for mount in mounts):
                config = self.state / f"config.pre-{stamp}.tar"
                backup(previous, "/config/.", config)
                print(f"Retained config backup {config}.", flush=True)
            txn["phase"] = "apply"
            save(self.journal, txn)
            candidate = self.up(self.pending)
            if image_id(candidate, container=True) != new_id:
                raise HostUpdateError("The running container does not match the pinned digest.")
            self.probe(version)
            txn["phase"] = "commit"
            save(self.journal, txn)
            self.finish(txn)
        except ImageUnavailable:
            if not watch:
                self.failed_receipt(version)
            raise
        except (HostUpdateError, OSError, ValueError):
            if txn is None:
                self.failed_receipt(version)
            else:
                self.recover(txn)
            raise


def numeric_version(version: str) -> tuple[int, ...]:
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", version):
        raise ImageUpdateError("Use a stable SwB release version.")
    return tuple(map(int, version.split(".")))


def image_id(reference: str, *, container: bool = False) -> str:
    scope, field = ("container", ".Image") if container else ("image", ".Id")
    value = docker(scope, "inspect", "--format", "{{" + field + "}}", reference).decode().strip()
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", value):
        raise HostUpdateError("Docker did not report a valid image ID.")
    return value


def backup(container: str, source: str, destination: Path) -> None:
    with NamedTemporaryFile(dir=destination.parent, delete=False) as saved:
        temp = Path(saved.name)
        try:
            docker("cp", "-a", f"{container}:{source}", "-", stdout=saved, timeout=600)
            saved.flush()
            os.fsync(saved.fileno())
            if not tarfile.is_tarfile(temp):
                raise HostUpdateError("Docker did not produce a data archive.")
            temp.replace(destination)
        finally:
            temp.unlink(missing_ok=True)


async def lookup(version: str, target: str) -> str:
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        return await resolve_image(client, version, target=target)


def main() -> int:
    parser = argparse.ArgumentParser(description="Update an existing SwB Compose service from the host.")
    parser.add_argument("--layout", choices=("root", "caddy"), required=True)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--watch", action="store_true")
    action.add_argument("--version")
    parser.add_argument("--image")
    args = parser.parse_args()
    if args.image and not args.version:
        parser.error("--image requires --version")
    try:
        if args.version:
            numeric_version(args.version)
        compose = Compose(args.layout)
        with (compose.state / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if compose.journal.exists():
                compose.recover(json.loads(compose.journal.read_text()))
            if args.version:
                compose.update(args.version, args.image)
                return 0
            while True:
                ticket = json.loads(compose.exec(_STATE, "read"))
                if isinstance(ticket, dict) and set(ticket) == {"version", "image"}:
                    version, image = ticket["version"], ticket["image"]
                    if isinstance(version, str) and isinstance(image, str):
                        try:
                            numeric_version(version)
                            compose.update(version, image, watch=True)
                        except ImageUnavailable:
                            time.sleep(30)
                        except (HostUpdateError, ImageUpdateError) as error:
                            print(f"SwB Compose update: {error}", file=sys.stderr, flush=True)
                            if compose.journal.exists():
                                return 1
                time.sleep(5)
    except (HostUpdateError, ImageUpdateError) as error:
        print(f"SwB Compose update: {error}", file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError):
        print("SwB Compose update could not access its Docker service or private state.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
