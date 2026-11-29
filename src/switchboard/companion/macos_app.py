from __future__ import annotations

import ctypes
import hashlib
import json
import os
import plistlib
import re
import shutil
import stat
import subprocess
import tempfile
import urllib.request
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from typing import Literal, TypedDict
from urllib.error import HTTPError
from urllib.parse import urlsplit
from xml.parsers.expat import ExpatError

from .. import USER_AGENT, __version__
from .state import CompanionError

APP_NAME = "SwB Companion.app"
BUNDLE_ID = "one.swb.companion"
_EXECUTABLE = "SwBCompanion"
_SERVICE_VERSION = "1"
_ASSET = "swb-companion-macos.zip"
_RELEASE = "https://github.com/ZhehanZhang/SwB/releases/download/"
_LATEST_RELEASE = "https://api.github.com/repos/ZhehanZhang/SwB/releases/latest"
_DOWNLOAD_HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
_MAX_ARCHIVE = 32 * 1024 * 1024
_MAX_EXTRACTED = 64 * 1024 * 1024
_MAX_METADATA = 256 * 1024
_RENAME_SWAP = 0x00000002
_STABLE_VERSION = re.compile(r"(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})")


class _RolledBack(CompanionError):
    pass


class UpdateStatus(TypedDict):
    current: str
    target: str
    outcome: Literal["updated", "failed", "rolled_back", "unavailable", "major"]


def app_path() -> Path:
    return Path.home() / "Applications" / APP_NAME


def _manifest() -> tuple[str, str] | None:
    path = Path(__file__).with_name("macos-helper.json")
    try:
        try:
            info = path.lstat()
        except FileNotFoundError:
            return None
        if not stat.S_ISREG(info.st_mode):
            raise ValueError
        with path.open("rb") as stream:
            raw = stream.read(1025)
        if len(raw) > 1024:
            raise ValueError
        data = json.loads(raw)
        digest, team = data["sha256"], data["team_id"]
        if re.fullmatch(r"[a-f0-9]{64}", digest) and re.fullmatch(r"[A-Z0-9]{10}", team):
            return digest, team
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        pass
    raise CompanionError("The SwB Companion release manifest is invalid. Reinstall the official SwB release.")


def _system(*argv: str) -> None:
    try:
        result = subprocess.run(argv, check=False, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        if result.returncode == 0:
            return
    except (OSError, subprocess.SubprocessError):
        pass
    raise CompanionError("macOS could not verify the SwB Companion app.")


def _bundle_info(app: Path) -> dict:
    try:
        if not stat.S_ISDIR(app.lstat().st_mode):
            raise ValueError
        with (app / "Contents" / "Info.plist").open("rb") as stream:
            info = plistlib.loads(stream.read(65_536))
        if info["CFBundleIdentifier"] == BUNDLE_ID and info["CFBundleExecutable"] == _EXECUTABLE:
            return info
    except (OSError, ValueError, KeyError, TypeError, ExpatError, plistlib.InvalidFileException):
        pass
    raise CompanionError("Choose a valid SwB Companion app.")


def _is_current(info: dict) -> bool:
    return _compatible_version(info) is not None


def _version(value: object) -> tuple[int, int, int] | None:
    if isinstance(value, str) and (match := _STABLE_VERSION.fullmatch(value)):
        return int(match[1]), int(match[2]), int(match[3])
    return None


def _compatible_version(info: dict) -> tuple[int, int, int] | None:
    short = info.get("CFBundleShortVersionString")
    if (info.get("CFBundleVersion") == short
            and info.get("SwBCompanionServiceVersion") == _SERVICE_VERSION):
        return _version(short)
    return None


def verify_app(app: Path, team: str, *, current: bool = True, gatekeeper: bool = False) -> None:
    info = _bundle_info(app)
    if current and not _is_current(info):
        raise CompanionError("Install the SwB Companion app for this version of SwB.")
    if not re.fullmatch(r"[A-Z0-9]{10}", team):
        raise CompanionError("Check the SwB Companion signing identity.")
    requirement = (
        f'anchor apple generic and identifier "{BUNDLE_ID}" '
        "and certificate 1[field.1.2.840.113635.100.6.2.6] exists "
        "and certificate leaf[field.1.2.840.113635.100.6.1.13] exists "
        f'and certificate leaf[subject.OU] = "{team}"'
    )
    _system("/usr/bin/codesign", "--verify", "--deep", "--strict", "-R", f"={requirement}", str(app))
    if gatekeeper:
        _system("/usr/sbin/spctl", "--assess", "--type", "execute", str(app))


class _ReleaseRedirects(urllib.request.HTTPRedirectHandler):
    def __init__(self, hosts: set[str]):
        self.hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc not in self.hosts:
            raise CompanionError("The SwB Companion download moved to an unexpected address.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _latest_release() -> tuple[str, str | None] | None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _ReleaseRedirects(set()))
    request = urllib.request.Request(_LATEST_RELEASE, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": USER_AGENT,
    })
    try:
        with opener.open(request, timeout=10) as source:
            raw = source.read(_MAX_METADATA + 1)
        if len(raw) > _MAX_METADATA:
            raise ValueError
        release = json.loads(raw)
        if not isinstance(release, dict):
            raise ValueError
        tag = release.get("tag_name")
        if (release.get("draft") is not False or release.get("prerelease") is not False
                or not isinstance(tag, str) or not tag.startswith("v") or _version(tag[1:]) is None):
            return None
        assets = release.get("assets")
        if not isinstance(assets, list):
            raise ValueError
        matches = [item for item in assets if isinstance(item, dict) and item.get("name") == _ASSET]
        if len(matches) == 1:
            asset = matches[0]
            size, digest = asset.get("size"), asset.get("digest")
            if (asset.get("state") == "uploaded" and type(size) is int and 0 < size <= _MAX_ARCHIVE
                    and isinstance(digest, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", digest)):
                return tag[1:], digest[7:]
        return tag[1:], None
    except HTTPError as error:
        error.close()
        if error.code == 404:
            return None
    except (OSError, ValueError, RecursionError):
        pass
    raise CompanionError("SwB could not check for a Companion app update.")


def _download(archive: Path, digest: str, *, version: str | None = None) -> None:
    version = __version__ if version is None else version
    if _version(version) is None:
        raise CompanionError("Choose a stable SwB Companion release.")
    hasher = hashlib.sha256()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _ReleaseRedirects(_DOWNLOAD_HOSTS))
    try:
        with opener.open(f"{_RELEASE}v{version}/{_ASSET}", timeout=30) as source, archive.open("xb") as target:
            size = 0
            while chunk := source.read(64 * 1024):
                size += len(chunk)
                if size > _MAX_ARCHIVE:
                    raise CompanionError("The SwB Companion download is too large.")
                hasher.update(chunk)
                target.write(chunk)
    except (OSError, ValueError):
        raise CompanionError("SwB could not download the Mac Companion app.") from None
    if hasher.hexdigest() != digest:
        raise CompanionError("The SwB Companion download did not match this SwB release.")


def _extract(archive: Path, directory: Path) -> Path:
    try:
        with zipfile.ZipFile(archive) as package:
            seen = set()
            size = 0
            for member in package.infolist():
                name = PurePosixPath(member.filename)
                path = name.as_posix().casefold()
                kind = stat.S_IFMT(member.external_attr >> 16)
                size += member.file_size
                if (member.orig_filename != member.filename or not name.parts or name.parts[0] not in (APP_NAME, "__MACOSX")
                        or ".." in name.parts or "\\" in member.filename or path in seen
                        or kind not in (0, stat.S_IFDIR, stat.S_IFREG)
                        or len(seen) >= 128 or size > _MAX_EXTRACTED):
                    raise ValueError
                package.open(member).close()
                seen.add(path)
    except (OSError, RuntimeError, ValueError, zipfile.BadZipFile):
        raise CompanionError("The SwB Companion archive has an invalid layout.") from None
    _system("/usr/bin/ditto", "-x", "-k", str(archive), str(directory))
    return directory / APP_NAME


@contextmanager
def _install_lock(app: Path) -> Iterator[bool]:
    import fcntl

    app.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    parent = app.parent.lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid != os.getuid() or parent.st_mode & 0o022:
        raise CompanionError("Choose a user-owned Applications directory for SwB Companion.")
    flags = os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK
    fd = os.open(app.parent / ".swb-companion.lock", flags, 0o600)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or info.st_nlink != 1):
            raise CompanionError("Choose a private SwB Companion installation lock.")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
        else:
            yield True
    finally:
        os.close(fd)


def _executable(app: Path) -> Path:
    return app / "Contents" / "MacOS" / _EXECUTABLE


def _swap(candidate: Path, app: Path) -> None:
    rename = ctypes.CDLL(None).renamex_np
    if rename(os.fsencode(candidate), os.fsencode(app), _RENAME_SWAP):
        raise CompanionError("SwB could not replace the installed Companion app.")


def _install_archive(app: Path, digest: str, team: str, *, old: bool, version: str | None = None) -> None:
    directory = Path(tempfile.mkdtemp(prefix=".swb-companion-", dir=app.parent))
    keep_previous = False
    try:
        archive = directory / _ASSET
        if version is None:
            _download(archive, digest)
        else:
            _download(archive, digest, version=version)
        candidate = _extract(archive, directory)
        verify_app(candidate, team, current=False, gatekeeper=True)
        if _compatible_version(_bundle_info(candidate)) != _version(version or __version__):
            raise CompanionError("The SwB Companion app does not match this release.")
        if version is not None:
            _system(str(_executable(candidate)), "/usr/bin/true", str(directory))
        if not old:
            candidate.rename(app)
            return
        _swap(candidate, app)
        if version is None:
            return
        try:
            _system(str(_executable(app)), "/usr/bin/true", str(directory))
        except CompanionError:
            try:
                _swap(candidate, app)
            except (OSError, CompanionError):
                keep_previous = True
                raise CompanionError(f"Previous verified SwB Companion app saved at {candidate}") from None
            raise _RolledBack("SwB restored the previous Companion app.") from None
    finally:
        if not keep_previous:
            shutil.rmtree(directory, ignore_errors=True)


def install_app() -> tuple[Path, bool] | None:
    manifest = _manifest()
    if manifest is None:
        return None
    digest, team = manifest
    app = app_path()
    executable = _executable(app)
    with _install_lock(app) as acquired:
        if not acquired:
            raise CompanionError("A SwB Companion app update is in progress. Try again.")
        old = app.exists() or app.is_symlink()
        if old:
            verify_app(app, team, current=False, gatekeeper=True)
            if _is_current(_bundle_info(app)):
                return executable, False
        _install_archive(app, digest, team, old=old)
    return executable, True


def update_app() -> UpdateStatus | None:
    manifest = _manifest()
    local = _version(__version__)
    if manifest is None or local is None:
        return None
    pinned_digest, team = manifest
    app = app_path()
    if not app.exists() or (release := _latest_release()) is None:
        return None
    version, digest = release
    latest = _version(version)
    if latest is None or latest < local:
        return None
    if latest == local:
        digest = pinned_digest
    status: UpdateStatus = {"current": __version__, "target": version, "outcome": "failed"}
    try:
        with _install_lock(app) as acquired:
            if not acquired:
                return None
            info = _bundle_info(app)
            installed = info.get("CFBundleShortVersionString")
            if (installed_version := _version(installed)) is not None:
                if latest <= installed_version:
                    return None
                status["current"] = installed
            if latest[0] != local[0] or (installed_version is not None and latest[0] != installed_version[0]):
                status["outcome"] = "major"
                if installed_version is not None and latest[0] == installed_version[0]:
                    status["current"] = __version__
            elif digest is None:
                status["outcome"] = "unavailable"
            else:
                verify_app(app, team, current=False, gatekeeper=True)
                _install_archive(app, digest, team, old=True, version=version)
                status["outcome"] = "updated"
    except _RolledBack:
        status["outcome"] = "rolled_back"
    except (OSError, CompanionError) as error:
        if isinstance(error, CompanionError):
            print(error, flush=True)
    return status if status["current"] != status["target"] else None
