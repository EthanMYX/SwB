"""Compare the prompt pages on the docs site with the prompt sources in this checkout."""

import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {"prompts": ROOT / "docs/prompts"}


def manifest() -> dict[str, str]:
    return {f"/prompts/{path.name}": hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(SOURCES["prompts"].glob("*.md"))}


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "SwB-Prompt-Integrity"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read(2_000_000)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="https://swb.one")
    parser.add_argument("--manifest", action="store_true", help="print the manifest and exit")
    args = parser.parse_args()
    expected = manifest()
    if args.manifest:
        print(json.dumps(expected, indent=2))
        return
    bad = []
    for path, digest in expected.items():
        try:
            live = hashlib.sha256(fetch(args.base.rstrip("/") + path)).hexdigest()
        except OSError as e:
            bad.append(f"{path} fetch failed: {e}")
            continue
        if live != digest:
            bad.append(f"{path} live {live} expected {digest}")
    for line in bad:
        print(line)
    print(f"{len(expected) - len(bad)} of {len(expected)} prompt pages match.")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
