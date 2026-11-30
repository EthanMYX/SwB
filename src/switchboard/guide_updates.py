"""Signed guide updates.

SwB serves the guide bundle packaged with the release. A remote guide bundle is accepted only inside a signed envelope.
The release key is an Ed25519 key held offline by the release manager. The package carries the public keys in
guides/release-keys.json. An envelope is accepted when its signature matches a bundled key, its hash matches the payload,
and its version is higher than the last accepted version. Every other case keeps the bundled copy.

SwB 1.1.1 fetches no remote guidance, so the server calls select_bundle with no envelope. The checks stay here for the
first release that fetches one.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass
from importlib.resources import files
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

FORMAT = "swb-guide-bundle-v1"
MAX_PAYLOAD = 2 * 1024 * 1024


class UpdateRejected(ValueError):
    pass


@dataclass(frozen=True)
class Accepted:
    version: int
    sha256: str
    key_id: str
    bundle: dict[str, Any]


def signed_message(version: int, sha256: str) -> bytes:
    return f"{FORMAT}\n{version}\n{sha256}\n".encode()


def key_id(public: bytes) -> str:
    return hashlib.sha256(public).hexdigest()[:16]


def release_keys() -> list[bytes]:
    data = json.loads(files("switchboard").joinpath("guides", "release-keys.json").read_text(encoding="utf-8"))
    keys = [base64.b64decode(entry["ed25519"], validate=True) for entry in data["keys"]]
    if any(len(k) != 32 for k in keys):
        raise ValueError("release keys must be raw 32-byte Ed25519 public keys")
    return keys


def _b64(value: Any, field: str) -> bytes:
    if not isinstance(value, str):
        raise UpdateRejected(f"{field} is missing")
    try:
        return base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as e:
        raise UpdateRejected(f"{field} is not base64") from e


def verify_update(envelope: Any, *, last_version: int, keys: list[bytes]) -> Accepted:
    if not keys:
        raise UpdateRejected("no release key is bundled")
    if not isinstance(envelope, dict) or envelope.get("format") != FORMAT:
        raise UpdateRejected("unknown envelope format")
    version, sha256 = envelope.get("version"), envelope.get("sha256")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise UpdateRejected("version must be a positive integer")
    if version <= last_version:
        raise UpdateRejected(f"version {version} is not newer than {last_version}")
    payload = _b64(envelope.get("payload"), "payload")
    if len(payload) > MAX_PAYLOAD:
        raise UpdateRejected("payload is too large")
    if not isinstance(sha256, str) or hashlib.sha256(payload).hexdigest() != sha256:
        raise UpdateRejected("payload hash does not match")
    signature = _b64(envelope.get("signature"), "signature")
    message = signed_message(version, sha256)
    for public in keys:
        try:
            Ed25519PublicKey.from_public_bytes(public).verify(signature, message)
        except InvalidSignature:
            continue
        try:
            bundle = json.loads(payload)
        except ValueError as e:
            raise UpdateRejected("payload is not JSON") from e
        if not isinstance(bundle, dict) or not isinstance(bundle.get("guides"), dict):
            raise UpdateRejected("payload is not a guide bundle")
        return Accepted(version, sha256, key_id(public), bundle)
    raise UpdateRejected("signature does not match a release key")


def select_bundle(bundled: dict[str, Any], envelope: Any, *, last_version: int,
                  audit: Callable[[str, str, str], None], keys: list[bytes] | None = None) -> tuple[dict[str, Any], int]:
    """Return the guide bundle to serve and the last accepted version."""
    if envelope is None:
        return bundled, last_version
    try:
        accepted = verify_update(envelope, last_version=last_version, keys=release_keys() if keys is None else keys)
    except (UpdateRejected, ValueError, OSError) as e:
        audit("guide_update", "rejected", str(e))
        return bundled, last_version
    audit("guide_update", "accepted", f"version {accepted.version} sha256 {accepted.sha256} key {accepted.key_id}")
    return accepted.bundle, accepted.version
