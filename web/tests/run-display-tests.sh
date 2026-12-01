#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
output="$(mktemp -d .display-tests.XXXXXX)"
trap 'rm -rf "$output"' EXIT
node_modules/.bin/tsc --ignoreConfig --module nodenext --target es2022 --resolveJsonModule \
  --rootDir .. --outDir "$output" --types node,vite/client --strict --skipLibCheck tests/display.test.ts tests/i18n-runtime.test.ts tests/target-identity.test.ts
node --test "$output/web/tests/display.test.js" "$output/web/tests/i18n-runtime.test.js" "$output/web/tests/target-identity.test.js"
node --test tests/board-render.test.mjs
