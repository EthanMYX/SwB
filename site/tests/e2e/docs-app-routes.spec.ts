import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes as Html } from 'parse5';
import { locales, localize } from '../../lib/i18n';

function* publicText(node: Html.Node): Generator<string> {
  if (defaultTreeAdapter.isTextNode(node)) yield node.value;
  if (defaultTreeAdapter.isElementNode(node)
    && (['code', 'pre', 'script', 'style', 'template'].includes(node.tagName)
      || node.attrs.some(({ name }) => name === 'hidden'))) return;
  if ('childNodes' in node) for (const child of node.childNodes) yield* publicText(child);
}

const retired = /(?<![\p{L}\p{N}])(?:agent tools?|agent apps?|apps für agenten|agenten-apps?|aplicaciones para agentes|apps? de agentes|applications? pour agents|applications? d[’']agents|harness|ade|t3 code|hermes)(?![\p{L}\p{N}])|エージェント管理アプリ|エージェントアプリ|에이전트 관리 앱|에이전트 앱|智能体应用|代理應用程式/iu;

function explainer(locale: string) {
  const overview = readFileSync(resolve(__dirname, `../../../docs/${locale}/overview.mdx`), 'utf8');
  return overview.split('[#every-agent]')[1].split('\n## ')[0].replaceAll('**', '');
}

for (const locale of locales) {
  test(`${locale} latest pages use the five app group names`, async ({ request }) => {
    const approved = explainer(locale);
    test.setTimeout(60_000);
    const sitemap = await request.get('/sitemap.xml');
    const urls = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map((match) => new URL(match[1]).pathname)
      .filter((path) => path === localize(locale, '/')
        || path === localize(locale, '/about')
        || path === localize(locale, '/docs')
        || path.startsWith(localize(locale, '/docs/')))
      .filter((path) => !/\/docs\/(?:v\d|release-notes)/.test(path));
    expect(urls.length).toBeGreaterThan(20);
    for (let index = 0; index < urls.length; index += 8) {
      await Promise.all(urls.slice(index, index + 8).map(async (url) => {
        const response = await request.get(url, { maxRedirects: 0 });
        expect.soft(response.status(), url).toBe(200);
        const lines = [...publicText(parse(await response.text()))].map((text) => text.trim()).filter(Boolean);
        expect.soft(lines.filter((text) => (retired.test(text) && !approved.includes(text)) || text === 'Blocks'), url).toEqual([]);
      }));
    }
  });
}

test('llms.txt uses the latest names only', async ({ request }) => {
  const response = await request.get('/llms.txt');
  expect(response.status()).toBe(200);
  const labels = (await response.text()).replace(/\(https?:\/\/[^\s)]+\)/g, '');
  expect(labels.match(retired)?.[0] ?? '').toBe('');
  expect(labels).not.toMatch(/\[Blocks\]/);
});

test('wheel aliases return direct pages with their canonical guide and bookmark', async ({ request }) => {
  for (const locale of locales) {
    for (const [old, current, id] of [
      ['/docs/blocks/coding-agents', '/docs/setup/claude-code', 'claude-code-channel'],
      ['/docs/blocks/local-sessions', '/docs/local-sessions', 'agent-tools'],
    ]) {
      const response = await request.get(localize(locale, old), { maxRedirects: 0 });
      expect(response.status(), response.url()).toBe(200);
      const html = await response.text();
      expect(html).toContain(`rel="canonical" href="https://swb.one${localize(locale, current)}"`);
      expect(html).toContain(`id="${id}"`);
    }
  }
});

test('split block bookmarks open the matching setup page', async ({ page }) => {
  for (const [old, current] of [
    ['/docs/blocks/claude#routines', '/docs/setup/claude-project#routines'],
    ['/docs/blocks/chatgpt#chatgpt-dots', '/docs/setup/dots#chatgpt-dots'],
    ['/docs/blocks/grok#how-a-wake-works', '/docs/setup/grok-bot#how-a-wake-works'],
    ['/zh-Hans/docs/blocks/claude#routine', '/zh-Hans/docs/setup/claude-project#routines'],
  ]) {
    await page.goto(old);
    await expect(page).toHaveURL(current);
    await expect(page.locator(`[id="${current.split('#')[1]}"]`)).toBeVisible();
  }
});
