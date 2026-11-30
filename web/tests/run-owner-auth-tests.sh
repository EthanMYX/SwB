#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
output="$(mktemp -d .auth-tests.XXXXXX)"
trap 'rm -rf "$output"' EXIT
node_modules/.bin/tsc --ignoreConfig --module nodenext --target es2022 --resolveJsonModule \
  --rootDir .. --outDir "$output" --types node,vite/client --strict --skipLibCheck tests/owner-auth.test.ts
node --test "$output/web/tests/owner-auth.test.js"
node --test tests/update-control.test.mjs
