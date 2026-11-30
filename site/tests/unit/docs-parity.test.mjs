import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const site = new URL('../../', import.meta.url).pathname;
const docs = join(site, '..', 'docs');
const locales = [...readFileSync(join(site, 'lib/i18n.ts'), 'utf8').match(/locales = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);

const files = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.mdx') ? [relative(docs, path).split('/').slice(1).join('/')] : [];
}).sort();

function shape(lang, file) {
  const headings = [];
  const tables = [];
  let blocks = 0;
  let fence = false;
  let table;
  for (const line of readFileSync(join(docs, lang, file), 'utf8').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      if (!fence) blocks += 1;
      fence = !fence;
      table = undefined;
      continue;
    }
    if (fence) continue;
    const heading = line.match(/^(#{2,3})\s+.*?(?:\s\[#([^\]]+)\])?\s*$/);
    if (heading) headings.push(`H${heading[1].length}${heading[2] ? ` #${heading[2]}` : ''}`);
    if (!line.startsWith('|')) { table = undefined; continue; }
    if (!table) { table = { rows: 0, keys: [] }; tables.push(table); continue; }
    if (/^\|[\s:|-]+\|?\s*$/.test(line)) continue;
    table.rows += 1;
    const first = line.split(/(?<!\\)\|/)[1]?.trim() ?? '';
    table.keys.push(/^`[^`]+`$/.test(first) ? first : null);
  }
  return { headings, tables, blocks };
}

const english = files(join(docs, 'en'));
const localizedAnchors = new Set(['about.mdx']);

for (const lang of locales.filter((locale) => locale !== 'en')) {
  test(`${lang} docs keep the English heading anchors, table rows and code blocks`, () => {
    const problems = [];
    for (const file of english) {
      const en = shape('en', file);
      const local = shape(lang, file);
      if (JSON.stringify(local.headings.map((heading) => heading.split(' ')[0])) !== JSON.stringify(en.headings.map((heading) => heading.split(' ')[0]))) {
        problems.push(`${file} H2/H3 levels ${en.headings.map((heading) => heading.split(' ')[0]).join(' ')} became ${local.headings.map((heading) => heading.split(' ')[0]).join(' ')}`);
      }
      const pinned = (list) => list.filter((heading) => heading.includes('#')).join(' ');
      if (!localizedAnchors.has(file) && pinned(local.headings) !== pinned(en.headings)) problems.push(`${file} pinned anchors ${pinned(en.headings)} became ${pinned(local.headings)}`);
      if (local.blocks !== en.blocks) problems.push(`${file} code blocks ${en.blocks} became ${local.blocks}`);
      if (local.tables.length !== en.tables.length) problems.push(`${file} tables ${en.tables.length} became ${local.tables.length}`);
      else en.tables.forEach((table, index) => {
        if (local.tables[index].rows !== table.rows) problems.push(`${file} table ${index + 1} rows ${table.rows} became ${local.tables[index].rows}`);
        else if (JSON.stringify(local.tables[index].keys) !== JSON.stringify(table.keys)) problems.push(`${file} table ${index + 1} row keys differ`);
      });
    }
    assert.deepEqual(problems, []);
  });
}
