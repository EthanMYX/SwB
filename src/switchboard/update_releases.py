from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import httpx
from packaging.specifiers import InvalidSpecifier, SpecifierSet

PYPI_SIMPLE = "https://pypi.org/simple/swb-one/"
SIMPLE_MEDIA_TYPE = "application/vnd.pypi.simple.v1+json"
SHA256 = re.compile(r"[0-9a-f]{64}")
STABLE = re.compile(r"(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})")
WHEEL = re.compile(r"swb_one-([0-9.]+)-py3-none-any\.whl")
MAX_INDEX = 8 * 1024 * 1024
MAX_WHEEL = 64 * 1024 * 1024


class UpdateError(ValueError):
    pass


@dataclass(frozen=True)
class Release:
    version: str
    filename: str
    url: str
    sha256: str
    python: str | None


def version_key(value: str) -> tuple[int, ...]:
    return tuple(map(int, value.split(".")))


async def releases(client: httpx.AsyncClient) -> list[Release]:
    async with client.stream("GET", PYPI_SIMPLE, headers={"Accept": SIMPLE_MEDIA_TYPE}, follow_redirects=False) as response:
        response.raise_for_status()
        if response.headers.get("content-type", "").split(";", 1)[0].strip() != SIMPLE_MEDIA_TYPE:
            raise UpdateError("Invalid PyPI response type")
        data = await response_json(response, MAX_INDEX)
    if not isinstance(data, dict) or data.get("name") != "swb-one" or not isinstance(data.get("files"), list):
        raise UpdateError("Invalid PyPI release index")
    result: dict[str, Release] = {}
    for entry in data["files"]:
        if not isinstance(entry, dict) or entry.get("yanked", True) is not False:
            continue
        filename = entry.get("filename")
        if not isinstance(filename, str) or not (match := WHEEL.fullmatch(filename)):
            continue
        version = match[1]
        if not STABLE.fullmatch(version):
            continue
        digest = entry.get("hashes")
        digest = digest.get("sha256") if isinstance(digest, dict) else None
        url = entry.get("url")
        python = entry.get("requires-python")
        if not isinstance(digest, str) or not SHA256.fullmatch(digest) or not wheel_url(url, filename):
            raise UpdateError("Invalid PyPI wheel metadata")
        if python is not None:
            if not isinstance(python, str):
                raise UpdateError("Invalid wheel Python version")
            try:
                SpecifierSet(python)
            except InvalidSpecifier:
                raise UpdateError("Invalid wheel Python version") from None
        if version in result:
            raise UpdateError("Duplicate PyPI wheel")
        result[version] = Release(version, filename, url, digest, python)
    return sorted(result.values(), key=lambda release: version_key(release.version), reverse=True)


async def response_bytes(response: httpx.Response, limit: int) -> bytes:
    body = bytearray()
    async for chunk in response.aiter_bytes(chunk_size=65536):
        if len(body) + len(chunk) > limit:
            raise UpdateError("Update metadata exceeds size limit")
        body.extend(chunk)
    return bytes(body)


async def response_json(response: httpx.Response, limit: int) -> object:
    try:
        return json.loads(await response_bytes(response, limit))
    except RecursionError:
        raise UpdateError("Invalid update metadata") from None


def wheel_url(url: object, filename: str) -> bool:
    if not isinstance(url, str) or len(url) > 512:
        return False
    parts = urlsplit(url)
    return (parts.scheme == "https" and parts.netloc == "files.pythonhosted.org" and not parts.query and not parts.fragment
            and re.fullmatch(r"/packages/(?:[0-9a-f]+/){1,4}" + re.escape(filename), parts.path) is not None
            and url == f"https://files.pythonhosted.org{parts.path}")


def compatible(release: Release) -> bool:
    return release.python is None or ".".join(map(str, sys.version_info[:3])) in SpecifierSet(release.python)


async def stage_wheel(client: httpx.AsyncClient, release: Release, directory: Path) -> Path:
    if (release.filename != f"swb_one-{release.version}-py3-none-any.whl" or not STABLE.fullmatch(release.version)
            or not wheel_url(release.url, release.filename) or not SHA256.fullmatch(release.sha256)):
        raise UpdateError("Invalid wheel metadata")
    sha256 = hashlib.sha256()
    received = 0
    with NamedTemporaryFile(dir=directory, delete=False) as f:
        temp = Path(f.name)
        try:
            async with client.stream("GET", release.url, follow_redirects=False) as response:
                response.raise_for_status()
                async for chunk in response.aiter_bytes(chunk_size=65536):
                    received += len(chunk)
                    if received > MAX_WHEEL:
                        raise UpdateError("Wheel exceeds size limit")
                    sha256.update(chunk)
                    f.write(chunk)
            if not received or sha256.hexdigest() != release.sha256:
                raise UpdateError("Wheel SHA-256 mismatch")
            f.flush()
            os.fsync(f.fileno())
            f.close()
            return temp.replace(directory / release.filename)
        finally:
            temp.unlink(missing_ok=True)
