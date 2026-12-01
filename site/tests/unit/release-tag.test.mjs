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

test('public commands follow the default branch and the latest release', () => {
  const files = execFileSync('git', ['ls-files', 'README*.md', 'deploy/README.md', 'docs', 'site/app', 'site/components', 'site/lib', 'src/switchboard/prompts', ':!docs/versions', ':!docs/release-notes'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((path) => /\.(md|mdx|ts|tsx)$/.test(path));
  const pinned = [/--branch v/, /--branch \$\{/, /==1\./, /ghcr\.io\/zhehanzhang\/swb:1\./, /:1\.\d+\.\d+(?![\w.-])/, /release\/1\.0/, /\/tree\/(v\d|\$\{)/, /git fetch origin tag/];
  const found = files.flatMap((path) => read(path).split('\n').flatMap((line, index) =>
    pinned.some((pattern) => pattern.test(line)) && !/img\.shields\.io/.test(line) ? [path + ':' + (index + 1) + ' ' + line.trim()] : []));
  assert.deepEqual(found, []);
});
