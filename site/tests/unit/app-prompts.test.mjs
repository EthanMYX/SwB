import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { combineSetupPrompts } from '../../lib/setup-picker.ts';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const locales = ['en', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'ko', 'ja'];
const apps = [...read('site/lib/app-groups.ts').matchAll(/\['([^']+)', '([a-z0-9-]+)', '[a-z0-9-]+', '([a-z0-9-]+)'\]/g)]
  .map(([, name, id, prompt]) => ({ name, id, prompt }));
const genericLink = /\/docs(?:\/v[\d.]+)?\/setup\/(?:coding-agent|agent-tool)(?![\w-])/;
const promptDirs = ['docs/prompts', 'src/switchboard/prompts/setup'];
const sources = Object.fromEntries(readdirSync(new URL('docs/prompts/', root)).map((file) => [file.replace(/\.md$/, ''), read(`docs/prompts/${file}`)]));
const groupFolders = ['assistants', 'terminal', 'workspaces', 'chat', 'events'];

function count(text, phrase) {
  return text.split(phrase).length - 1;
}

test('lists every app id', () => {
  assert.equal(apps.length, 46);
  assert.equal(new Set(apps.map(({ id }) => id)).size, 46);
});

test('gives every app a page and a sidebar entry in each locale', () => {
  for (const lang of locales) {
    const sidebar = groupFolders.map((group) => read(`docs/${lang}/(apps)/(${group})/meta.json`)).join('\n');
    for (const { id } of apps) {
      assert.ok(existsSync(new URL(`docs/${lang}/setup/${id}.mdx`, root)), `${lang} page ${id}`);
      assert.ok(sidebar.includes(`"../../setup/${id}"`), `${lang} sidebar ${id}`);
    }
  }
});

test('gives every app its own prompt that names the app and links its own page', () => {
  for (const { name, id, prompt } of apps) {
    assert.equal(prompt, prompt === 'webhook' ? 'webhook' : id, `prompt id for ${id}`);
    assert.ok(sources[prompt], `prompt file for ${id}`);
    const stem = name.split(/[ /]/)[0].toLowerCase().replace(/s$/, '');
    assert.ok(sources[prompt].toLowerCase().includes(stem), `${id} prompt names ${name}`);
    assert.ok(sources[prompt].includes(`https://swb.one/docs/setup/${id}`), `${id} prompt links its own page`);
    for (const lang of locales) {
      const page = read(`docs/${lang}/setup/${id}.mdx`);
      assert.ok(page.includes(`<SetupPrompt name="${prompt}"`), `${lang} page ${id} uses its own prompt`);
    }
  }
});

test('links no generic setup page from any prompt', () => {
  for (const dir of promptDirs) {
    for (const file of readdirSync(new URL(`${dir}/`, root))) {
      assert.doesNotMatch(read(`${dir}/${file}`), genericLink, `${dir}/${file}`);
    }
  }
  const prompt = combineSetupPrompts(sources, apps.map(({ id }) => id), apps);
  assert.doesNotMatch(prompt, genericLink);
  for (const { name } of apps) assert.ok(prompt.includes(`### ${name}`), name);
  assert.match('Use https://swb.one/docs/setup/coding-agent.', genericLink);
  assert.match('Use https://swb.one/docs/v1.1/setup/agent-tool#x', genericLink);
});

test('links each selected app’s own page from the combined prompt', () => {
  const mixed = ['claude', 'codex', 'cmux', 'slack', 'devin', 'github'];
  const prompt = combineSetupPrompts(sources, mixed, apps);
  for (const id of mixed) {
    const { name } = apps.find((app) => app.id === id);
    assert.ok(prompt.includes(`### ${name}`), name);
    assert.ok(prompt.includes(`https://swb.one/docs/setup/${id}`), id);
  }
});

test('gives each selected terminal agent its own named section and guide', () => {
  const prompt = combineSetupPrompts(sources, ['codex', 'claude-code'], apps);
  assert.deepEqual([...prompt.matchAll(/^### (.+)$/gm)].map(([, name]) => name).slice(0, 2), ['Claude Code', 'Codex']);
  assert.match(prompt, /^Read the setup guides at .*docs\/setup\/claude-code, .*docs\/setup\/codex\./);
  assert.equal(count(prompt, 'claude mcp add --transport http --scope user swb'), 1);
  assert.equal(count(prompt, 'codex mcp add swb'), 1);
  assert.equal(count(prompt, '~/.gemini/config/mcp_config.json'), 0);

  const antigravity = combineSetupPrompts(sources, ['antigravity-cli'], apps);
  assert.equal(count(antigravity, '"serverUrl": "https://swb.example.com/mcp"'), 1);
  assert.equal(count(antigravity, '~/.gemini/config/mcp_config.json'), 1);
  assert.equal(count(antigravity, 'codex mcp add swb'), 0);
});
