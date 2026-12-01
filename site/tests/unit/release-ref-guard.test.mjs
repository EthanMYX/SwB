import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(new URL('../../', import.meta.url).pathname, '..');
const ci = [/^\.github\//, /^scripts\/check_installer_parity\.sh$/];
const pinned = /^docs\/versions\//;
const tests = /(^|\/)tests?\/|(^|\/)test_[^/]*\.py$|\.spec\.ts$|\.test\.mjs$/;

test('public pages, READMEs and bundled prompts name main or a release tag', () => {
  const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const hits = files
    .filter((file) => !ci.some((pattern) => pattern.test(file)) && !pinned.test(file) && !tests.test(file))
    .filter((file) => /\.(md|mdx|ts|tsx|mjs|js|json|py|yaml|yml|toml|txt|html)$/.test(file))
    .filter((file) => readFileSync(join(root, file), 'utf8').includes('release/1.0'));
  assert.deepEqual(hits, []);
});
