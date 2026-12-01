import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const site = new URL('../../', import.meta.url).pathname;
const docs = join(site, '..', 'docs');
const locales = [...readFileSync(join(site, 'lib/i18n.ts'), 'utf8').match(/locales = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);

const files = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.mdx') ? [path] : [];
});

function* prose(file) {
  let fence = false;
  let front = 0;
  for (const [index, raw] of readFileSync(file, 'utf8').split('\n').entries()) {
    if (raw.trim() === '---' && front < 2) { front += 1; continue; }
    const value = front < 2 ? raw.match(/^(title|description):\s*(.*)$/)?.[2] : raw;
    if (value === undefined) continue;
    if (/^\s*(```|~~~)/.test(value)) { fence = !fence; continue; }
    if (fence || /^\s*import\s/.test(value)) continue;
    yield {
      at: `${relative(docs, file)}:${index + 1}`,
      raw: value,
      text: value
        .replace(/\{\/\*.*?\*\/\}/g, '')
        .replace(/`[^`]*`/g, 'CODE')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, 'URL')
        .replace(/<[^>]*>/g, ' ')
        .replace(/[*_]{1,2}/g, ''),
    };
  }
}

const disclaimer = {
  en: /\b(unverified|untested|not (?:been )?(?:verified|tested)|disclaimer|caveats?|no guarantees?|legal advice)\b/i,
  de: /(ungeprüft|ungetestet|nicht (?:getestet|geprüft|verifiziert)|haftungsausschluss|keine gewähr)/i,
  es: /(sin verificar|sin probar|no (?:verificad|probad)[oa]s?|descargo de responsabilidad|sin garantía)/i,
  fr: /(non vérifié|non testé|pas (?:vérifié|testé)|avertissement juridique|sans garantie|clause de non-responsabilité)/i,
  ja: /(未検証|未確認|未テスト|免責|保証しません)/,
  ko: /(미검증|검증되지|테스트되지|면책|보증하지)/,
  'zh-Hans': /(未验证|未经验证|未测试|免责|不作保证)/,
  'zh-Hant': /(未驗證|未經驗證|未測試|免責|不作保證)/,
};
const englishNegation = /\b(unless|unable|neither|nor|nowhere)\b|\w+n['’]t\b/i;
const callout = /<Callout\b[^>]*\btype=["'](?:warn|warning|error|danger)["']|^\s*>\s*(?:\[!(?:WARNING|CAUTION|IMPORTANT|NOTE)\]|\*\*(?:Note|Warning|Caution|Important)\b)/i;
const draftComment = /\{\/\*[^}]*\b(unverified|untested|todo|fixme)\b[^}]*\*\/\}/i;
const sentenceLimit = 25;

test('the style check passes on every locale of the latest docs', () => {
  const run = spawnSync(process.execPath, ['--no-warnings', join(site, 'scripts/check-style.mjs')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout);
});

for (const lang of locales) {
  const pages = files(join(docs, lang));

  test(`${lang} docs prose keeps colons, semicolons, dashes and English negation out`, () => {
    const problems = [];
    for (const page of pages) {
      for (const { at, text } of prose(page)) {
        if (/[:;—–·：；]/.test(text)) problems.push(`${at} punctuation`);
        if (lang === 'en' && englishNegation.test(text)) problems.push(`${at} negation`);
      }
    }
    assert.deepEqual(problems, []);
  });

  test(`${lang} docs carry no disclaimers, caveat boxes or draft comments`, () => {
    const problems = [];
    for (const page of pages) {
      for (const { at, raw, text } of prose(page)) {
        if (disclaimer[lang].test(text)) problems.push(`${at} disclaimer`);
        if (callout.test(raw)) problems.push(`${at} caveat box`);
        if (draftComment.test(raw)) problems.push(`${at} draft comment`);
      }
    }
    assert.deepEqual(problems, []);
  });
}

test('every docs page has a title and a description in its frontmatter', () => {
  const problems = [];
  for (const lang of locales) {
    for (const page of files(join(docs, lang))) {
      const front = readFileSync(page, 'utf8').match(/^---\n([\s\S]*?)\n---\n/)?.[1];
      if (front === undefined) problems.push(`${relative(docs, page)} has no frontmatter`);
      else problems.push(...front.split('\n').filter((line) => !/^(title|description): \S/.test(line)).map((line) => `${relative(docs, page)} ${line}`));
    }
  }
  assert.deepEqual(problems, []);
});

test(`English docs sentences have ${sentenceLimit} words or fewer`, () => {
  const problems = [];
  for (const page of files(join(docs, 'en'))) {
    for (const { at, text } of prose(page)) {
      for (const cell of text.split('|')) {
        for (const sentence of cell.split(/(?<=[.!?])\s+/)) {
          const count = sentence.trim().split(/\s+/).filter(Boolean).length;
          if (count > sentenceLimit) problems.push(`${at} ${count} words: ${sentence.trim().slice(0, 60)}`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});
