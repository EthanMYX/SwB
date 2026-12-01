"""Sign, verify and check SwB guide bundles.

The release key is an Ed25519 key held offline. Keep the private key outside this repository and outside CI.
See RELEASING.md for the signing steps.
"""

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from switchboard.guide_updates import FORMAT, UpdateRejected, key_id, release_keys, signed_message, verify_update  # noqa: E402

BUNDLE = ROOT / "src/switchboard/guides/bundle.json"
PEM = re.compile(rb"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END (?:[A-Z]+ )?PRIVATE KEY-----")


def raw_public(private: Ed25519PrivateKey) -> bytes:
    return private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def load_private(path: Path) -> Ed25519PrivateKey:
    data = path.read_bytes()
    try:
        key = serialization.load_pem_private_key(data, password=None)
    except TypeError:
        key = serialization.load_pem_private_key(data, password=getpass.getpass("Key passphrase: ").encode())
    if not isinstance(key, Ed25519PrivateKey):
        raise SystemExit("The release key must be an Ed25519 key.")
    return key


def sign(args: argparse.Namespace) -> None:
    if os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"):
        raise SystemExit("Sign on the release manager's computer. The release key stays out of CI.")
    key_path = args.key.expanduser().resolve()
    if key_path.is_relative_to(ROOT):
        raise SystemExit("Keep the release key outside the repository.")
    private = load_private(key_path)
    public = raw_public(private)
    if public not in release_keys():
        raise SystemExit(f"Key {key_id(public)} is not in src/switchboard/guides/release-keys.json.")
    payload = args.payload.read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    envelope = {"format": FORMAT, "version": args.version, "sha256": digest,
                "payload": base64.b64encode(payload).decode(),
                "signature": base64.b64encode(private.sign(signed_message(args.version, digest))).decode()}
    verify_update(envelope, last_version=args.version - 1, keys=[public])
    args.out.write_text(json.dumps(envelope, indent=2) + "\n", encoding="utf-8")
    print(f"Signed version {args.version}, sha256 {digest}, key {key_id(public)}")


def verify(args: argparse.Namespace) -> None:
    envelope = json.loads(args.envelope.read_text(encoding="utf-8"))
    try:
        accepted = verify_update(envelope, last_version=args.last_version, keys=release_keys())
    except UpdateRejected as e:
        raise SystemExit(f"Rejected: {e}") from e
    print(f"Accepted version {accepted.version}, sha256 {accepted.sha256}, key {accepted.key_id}")


def public_key(args: argparse.Namespace) -> None:
    public = raw_public(load_private(args.key.expanduser()))
    print(json.dumps({"ed25519": base64.b64encode(public).decode(), "id": key_id(public)}))


def check(_: argparse.Namespace) -> None:
    keys = set(release_keys())
    tracked = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True).stdout.split(b"\0")
    leaked = []
    for name in filter(None, tracked):
        path = ROOT / name.decode()
        if not path.is_file() or path.stat().st_size > 1_000_000:
            continue
        for block in PEM.findall(path.read_bytes()):
            try:
                key = serialization.load_pem_private_key(block, password=None)
            except (TypeError, ValueError):
                continue
            if isinstance(key, Ed25519PrivateKey) and (not keys or raw_public(key) in keys):
                leaked.append(str(path.relative_to(ROOT)))
    if leaked:
        raise SystemExit("Remove Ed25519 private keys from the repository:\n" + "\n".join(sorted(set(leaked))))
    print(f"{len(keys)} release key(s) bundled. The repository holds no Ed25519 private key.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(required=True)
    p = sub.add_parser("sign", help="sign a guide bundle with the offline release key")
    p.add_argument("--key", type=Path, required=True)
    p.add_argument("--version", type=int, required=True)
    p.add_argument("--payload", type=Path, default=BUNDLE)
    p.add_argument("--out", type=Path, required=True)
    p.set_defaults(run=sign)
    p = sub.add_parser("verify", help="verify a signed envelope against the bundled release keys")
    p.add_argument("envelope", type=Path)
    p.add_argument("--last-version", type=int, default=0)
    p.set_defaults(run=verify)
    p = sub.add_parser("public-key", help="print the public key entry for release-keys.json")
    p.add_argument("--key", type=Path, required=True)
    p.set_defaults(run=public_key)
    p = sub.add_parser("check", help="CI check of the bundled keys and the repository")
    p.set_defaults(run=check)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
