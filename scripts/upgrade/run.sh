#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [[ $# != 1 ]]; then
    printf 'Usage: %s {uvx|pipx|docker|paas|tunnel}\n' "$0" >&2
    exit 2
fi
cd "$root"
exec uv run --no-project --python 3.13 --with 'httpx>=0.28,<1' \
    python scripts/upgrade/driver.py "$1" \
    --from-version "${SWB_UPGRADE_FROM:-1.0.0}" \
    --artifacts "${SWB_UPGRADE_ARTIFACTS:-$root/dist/upgrade}"
