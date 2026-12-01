import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const site = new URL('../../', import.meta.url).pathname;
const root = join(site, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const urls = read('site/lib/urls.ts');
const tag = urls.match(/releaseTag = '([^']+)'/)[1];
const repository = urls.match(/repository = '([^']+)'/)[1];

test('the site release tag is a published tag', () => {
  const refs = execFileSync('git', ['ls-remote', '--tags', repository + '.git', 'refs/tags/' + tag], { encoding: 'utf8' });
  assert.match(refs, new RegExp('\\trefs/tags/' + tag.replaceAll('.', '\\.') + '$', 'm'));
});

test('the docs deploy commands use the site release tag', () => {
  for (const locale of ['en', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'ko', 'ja']) {
    const deploy = read('docs/' + locale + '/deploy.mdx');
    assert.ok(deploy.includes('git clone --branch ' + tag + ' https://github.com/ZhehanZhang/SwB.git'), locale);
    assert.ok(deploy.includes('render.com/deploy?repo=https://github.com/ZhehanZhang/SwB/tree/' + tag + ')'), locale);
  }
});

test('the install guides pin the site release version', () => {
  const version = tag.slice(1);
  for (const locale of ['en', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'ko', 'ja']) {
    const install = read('docs/' + locale + '/install.mdx');
    assert.ok(install.includes('pipx install swb-one==' + version), locale);
    assert.ok(install.includes('ghcr.io/zhehanzhang/swb:' + version), locale);
  }
});
