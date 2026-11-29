from __future__ import annotations

import hashlib
import json
import re

import httpx

from .update_releases import response_bytes, response_json

_REPOSITORY = "zhehanzhang/swb"
_IMAGE = f"ghcr.io/{_REPOSITORY}"
_VERSION = re.compile(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}")
_DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
_MANIFEST_TYPES = (
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
)
_TARGETS = {
    "docker": "runtime",
    "ghcr": "runtime",
    "compose": "paas",
    "compose-runtime": "runtime",
    "compose-paas": "paas",
    "fly": "paas",
    "render": "paas",
    "railway": "paas",
    "koyeb": "paas",
}


class ImageUpdateError(ValueError):
    pass


class ImageUnavailable(ImageUpdateError):
    pass


def image_target(platform: str) -> str | None:
    return _TARGETS.get(platform)


def is_official_image(image: str) -> bool:
    return image.startswith(f"{_IMAGE}@") and _DIGEST.fullmatch(image.removeprefix(f"{_IMAGE}@")) is not None


async def resolve_image(client: httpx.AsyncClient, version: str, *, target: str) -> str:
    if not _VERSION.fullmatch(version) or target not in {"runtime", "paas"}:
        raise ImageUpdateError("Use a stable SwB release version and an official image target.")
    tag = version if target == "runtime" else f"{version}-paas"
    try:
        async with client.stream(
            "GET",
            "https://ghcr.io/token",
            params={"service": "ghcr.io", "scope": f"repository:{_REPOSITORY}:pull"},
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            payload = await response_json(response, 16 * 1024)
        token = payload.get("token") if isinstance(payload, dict) else None
        if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_.+/=-]+", token):
            raise ImageUpdateError("GHCR returned an invalid pull token.")
        async with client.stream(
            "GET",
            f"https://ghcr.io/v2/{_REPOSITORY}/manifests/{tag}",
            headers={"Accept": ", ".join(_MANIFEST_TYPES), "Authorization": f"Bearer {token}"},
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            digest = response.headers.get("Docker-Content-Digest", "")
            media_type = response.headers.get("Content-Type", "").split(";", 1)[0].strip()
            content = await response_bytes(response, 1024 * 1024)
            manifest = json.loads(content)
    except httpx.HTTPError:
        raise ImageUnavailable("The official SwB image is unavailable from GHCR.") from None
    except ImageUpdateError:
        raise
    except (ValueError, RecursionError):
        raise ImageUpdateError("GHCR returned invalid image metadata.") from None
    if (
        not _DIGEST.fullmatch(digest)
        or digest != f"sha256:{hashlib.sha256(content).hexdigest()}"
        or media_type not in _MANIFEST_TYPES
        or not isinstance(manifest, dict)
        or manifest.get("schemaVersion") != 2
        or manifest.get("mediaType", media_type) != media_type
    ):
        raise ImageUpdateError("GHCR did not return a verified OCI image digest.")
    return f"{_IMAGE}@{digest}"


def image_action(platform: str, version: str, *, image: str | None = None) -> str:
    if not _VERSION.fullmatch(version):
        raise ImageUpdateError("Use a stable SwB release version.")
    if image is not None and not is_official_image(image):
        raise ImageUpdateError("Use a verified official SwB image digest.")
    if platform == "cloudflare":
        return "Update SwB on the origin host. Cloudflare Tunnel only routes traffic."
    release = f"SwB v{version} on GitHub"
    if platform == "render":
        return f"On Render, choose **Deploy a specific commit** and select the commit for {release}."
    if platform == "railway":
        return f"Run `railway up --service SERVICE` from a clean checkout of {release} to update your existing service."
    if platform == "koyeb":
        return f"Run `koyeb services update APP/SERVICE --git-sha COMMIT` with the commit for {release}."
    if platform not in _TARGETS:
        return "Ask the deployment owner to back up SwB and update it through its deployment system."
    if image is None:
        return f"Wait for the official {image_target(platform)} image for SwB {version} to become available in GHCR."
    if platform in {"docker", "ghcr"}:
        return f"On the Docker host, recreate SwB with `{image}` and its existing data mount."
    if platform in {"compose", "compose-runtime", "compose-paas"}:
        layout = "caddy" if image_target(platform) == "paas" else "root"
        return (
            "On the Docker Compose host, run `UV_NO_INSTALL_PROJECT=1 uv run --locked --no-dev "
            f"python deploy/compose/update.py --layout {layout} "
            f"--version {version} --image {image}`."
        )
    return f"From your Fly.io app configuration, run `fly deploy --app APP --image {image}`."
