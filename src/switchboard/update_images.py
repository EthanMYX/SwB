from __future__ import annotations

import hashlib
import json
import re
from typing import NamedTuple

import httpx

from .i18n import t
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


class UpdateAction(NamedTuple):
    text: str
    key: str
    args: dict[str, str]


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


def image_action(platform: str, version: str, *, image: str | None = None, locale: str = "en") -> str:
    return image_action_details(platform, version, image=image, locale=locale).text


def image_action_details(platform: str, version: str, *, image: str | None = None, locale: str = "en") -> UpdateAction:
    if not _VERSION.fullmatch(version):
        raise ImageUpdateError("Use a stable SwB release version.")
    if image is not None and not is_official_image(image):
        raise ImageUpdateError("Use a verified official SwB image digest.")
    legacy_extra: dict[str, str] = {}
    if platform == "cloudflare":
        variant, args = "cloudflare", {"product": "SwB"}
        legacy_extra["tunnel"] = "Cloudflare Tunnel"
    elif platform in {"render", "railway", "koyeb"}:
        variant = platform
        args = {"product": "SwB", "version": f"v{version}", "host": "GitHub"}
        legacy_extra["release"] = t("owner.update.image.release", locale=locale, **args)
        if platform == "render":
            args.update(provider="Render", button="Deploy a specific commit")
        elif platform == "railway":
            args["command"] = "railway up --service SERVICE"
        else:
            args["command"] = "koyeb services update APP/SERVICE --git-sha COMMIT"
    elif (target := image_target(platform)) is None:
        variant, args = "unknownPlatform", {"product": "SwB"}
    elif image is None:
        variant, args = "wait", {"target": target, "product": "SwB", "version": version, "registry": "GHCR"}
    elif platform in {"docker", "ghcr"}:
        variant, args = "docker", {"provider": "Docker", "product": "SwB", "image": image}
    elif platform in {"compose", "compose-runtime", "compose-paas"}:
        layout = "caddy" if target == "paas" else "root"
        variant, args = "compose", {
            "provider": "Docker Compose",
            "command": ("UV_NO_INSTALL_PROJECT=1 uv run --locked --no-dev "
                        f"python deploy/compose/update.py --layout {layout} --version {version} --image {image}"),
        }
    else:
        variant, args = "fly", {"provider": "Fly.io", "command": f"fly deploy --app APP --image {image}"}
    return UpdateAction(
        t(f"owner.update.image.{variant}", locale=locale, **args, **legacy_extra),
        f"server.update.action.{variant}",
        args,
    )
