import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const site = new URL('../../', import.meta.url).pathname;
const root = join(site, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

test('the site release tag follows the package version', () => {
  const version = read('pyproject.toml').match(/^version = "([^"]+)"/m)[1];
  const tag = read('site/lib/urls.ts').match(/releaseTag = '([^']+)'/)[1];
  assert.equal(tag, 'v' + version);
  for (const locale of ['en', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'ko', 'ja']) {
    const deploy = read('docs/' + locale + '/deploy.mdx');
    assert.ok(deploy.includes('git clone --branch ' + tag + ' https://github.com/ZhehanZhang/SwB.git'), locale);
    assert.ok(deploy.includes('render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/' + tag + ')'), locale);
  }
});
