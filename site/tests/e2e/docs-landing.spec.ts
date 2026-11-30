import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { appChoices } from '../../lib/app-groups';
import { locales, localize } from '../../lib/i18n';

const titles = {
  en: 'Get started', de: 'Erste Schritte', es: 'Empezar', fr: 'Commencer', ja: 'はじめる',
  ko: '시작하기', 'zh-Hans': '开始使用', 'zh-Hant': '開始使用',
};
const docs = (name: string) => resolve(__dirname, '../../../docs', name);

for (const locale of locales) {
  test(`the docs root opens on Get started in ${locale}`, async ({ page, request }) => {
    const root = localize(locale, '/docs');
    const response = await request.get(root, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    await page.goto(root);
    await expect(page).toHaveURL(root);
    await expect(page.locator('#nd-page h1')).toHaveText(titles[locale]);
    await expect(page.locator('[data-app-setup-picker]')).toBeVisible();
    const start = localize(locale, '/docs/get-started');
    await page.goto(start);
    await expect(page.locator('#nd-page h1')).toHaveText(titles[locale]);
    const cards = page.locator('#nd-page a[href]').filter({ has: page.locator('h3') });
    await expect(cards).toHaveCount(3);
    for (const [index, slug] of ['install', 'first-run', 'connect'].entries()) {
      await expect(cards.nth(index)).toHaveAttribute('href', localize(locale, `/docs/${slug}`));
    }
  });
}

test('the former SwB term page lives under How it works as Overview', async ({ page }) => {
  await page.goto('/docs/overview');
  await expect(page.locator('#nd-page h1')).toHaveText('Overview');
  await expect(page.locator('#every-agent-works-in-its-own-app')).toHaveRole('heading');
  await expect(page.locator('#how-swb-works')).toHaveRole('heading');
});

test('the Get started picker lists the same apps as the Connect picker', async ({ page }) => {
  await page.goto('/docs/connect');
  const connect = await page.locator('[data-connect-picker] a:not([data-connect-more])').evaluateAll((links) =>
    links.map((link) => [link.textContent!.trim(), link.getAttribute('href')]));
  await page.goto('/docs/get-started');
  const picker = page.locator('[data-app-setup-picker]');
  const start = await picker.getByRole('checkbox').evaluateAll((boxes) =>
    boxes.map((box) => box.closest('label')!.textContent!.trim()));
  expect(start).toEqual(connect.map(([name]) => name));
  expect(connect.length).toBeGreaterThan(40);
  const groups = await picker.locator('h3').allTextContents();
  const connectGroups = await page.goto('/docs/connect').then(() => page.locator('[data-connect-picker] h2').allTextContents());
  expect(groups).toEqual(connectGroups);
});

test('ticking apps builds one combined prompt with a guide link per app', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/docs/get-started');
  const picker = page.locator('[data-app-setup-picker]');
  const copy = picker.getByRole('button', { name: 'Copy prompt', exact: true });
  const preview = picker.getByRole('textbox', { name: 'Setup prompt' });
  await expect(copy).toBeDisabled();
  await expect(preview).toHaveValue('');
  for (const name of ['Claude Code', 'Herdr', 'Slack', 'Feishu / Lark', 'Matrix', 'iMessage', 'Devin', 'Orca']) {
    await picker.getByRole('checkbox', { name, exact: true }).check();
  }
  const prompt = await preview.inputValue();
  expect(prompt).toContain('### Claude Code, Herdr');
  expect(prompt).toContain('### Devin');
  expect(prompt).toContain('### Orca');
  for (const name of ['Slack', 'Feishu / Lark', 'Matrix', 'iMessage']) expect(prompt).toContain(`### ${name}`);
  expect(prompt.match(/^### /gm)).toHaveLength(7);
  const guides = picker.locator('[data-app-guides] a');
  await expect(guides).toHaveCount(8);
  expect(await guides.evaluateAll((links) => links.map((link) => link.getAttribute('aria-label')))).toEqual(
    ['Claude Code', 'Orca', 'Herdr', 'Devin', 'Slack', 'Feishu / Lark', 'Matrix', 'iMessage']);
  await expect(guides.first()).toHaveAttribute('href', '/docs/setup/claude-code');
  await expect(guides.first()).toHaveAttribute('title', 'Claude Code');
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
  await picker.getByRole('checkbox', { name: 'Herdr', exact: true }).uncheck();
  expect(await preview.inputValue()).toContain('### Claude Code\n');
});

test('the picker preselects apps from the agents query', async ({ page }) => {
  await page.goto('/docs/get-started?agents=codex,webhook,chatgpt-dots');
  const picker = page.locator('[data-app-setup-picker]');
  await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(3);
  await expect(picker.getByRole('checkbox', { name: 'Webhooks', exact: true })).toBeChecked();
  await expect(picker.getByRole('checkbox', { name: 'ChatGPT dots', exact: true })).toBeChecked();
});

test('every English docs page keeps its anchors after the Overview move', () => {
  const source = readFileSync(docs('en/overview.mdx'), 'utf8');
  expect(source).toContain('## Every agent works in its own app');
  expect(source).toContain('## How SwB works');
});

test('the action row shows eight app marks and a +N control without wrapping', async ({ page }) => {
  await page.goto('/docs/get-started');
  const picker = page.locator('[data-app-setup-picker]');
  const names = await picker.getByRole('checkbox').evaluateAll((boxes) =>
    boxes.slice(0, 40).filter((_, index) => index % 2 === 0).map((box) => box.closest('label')!.textContent!.trim()));
  for (const name of names.slice(0, 20)) await picker.getByRole('checkbox', { name, exact: true }).check();
  const marks = picker.locator('[data-app-guides] a');
  await expect(marks).toHaveCount(8);
  await expect(picker.locator('[data-app-more]')).toHaveText('+12');
  const labels = await marks.evaluateAll((links) => links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('title'), link.getAttribute('href')]));
  for (const [label, title, href] of labels) {
    expect(label).toBeTruthy();
    expect(title).toBe(label);
    expect(href).toMatch(/^\/docs\/setup\//);
  }
  const geometry = await picker.locator('[data-app-actions]').evaluate((row) => {
    const prompt = row.parentElement!.querySelector('textarea')!.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const items = [...row.querySelectorAll('button, a')].filter((item) => item.getBoundingClientRect().width > 0)
      .map((item) => item.getBoundingClientRect());
    const marks = [...row.querySelectorAll('nav a, nav button')].map((item) => item.getBoundingClientRect());
    const gaps = marks.slice(1).map((mark, index) => Math.round(mark.left - marks[index].right));
    return {
      overflow: row.scrollWidth > row.clientWidth,
      singleLine: new Set(items.map((item) => Math.round(item.top + item.height / 2))).size === 1,
      left: Math.round(box.left - prompt.left),
      right: Math.round(box.right - prompt.right),
      sizes: [...new Set(marks.map((mark) => Math.round(mark.width)))],
      gaps: [...new Set(gaps)],
    };
  });
  expect(geometry).toEqual({ overflow: false, singleLine: true, left: 0, right: 0, sizes: [24], gaps: [geometry.gaps[0]] });
  expect(geometry.gaps).toHaveLength(1);
  await picker.locator('[data-app-more]').click();
  await expect(marks).toHaveCount(20);
  await expect(picker.locator('[data-app-more]')).toHaveAttribute('aria-expanded', 'true');
  await picker.locator('[data-app-more]').click();
  await expect(marks).toHaveCount(8);
});

const promptMarker = (prompt: string) => {
  const [first] = readFileSync(docs(`prompts/${prompt}.md`), 'utf8').split('\n');
  return first.match(/^Read the setup guide at (https:\/\/\S+?)\.$/)?.[1] ?? first;
};

test('every app id in the agents query ticks exactly that app and builds its prompt', async ({ page }) => {
  expect(appChoices).toHaveLength(46);
  for (const { id, name, prompt } of appChoices) {
    await page.goto(`/docs/get-started?agents=${id}`);
    const picker = page.locator('[data-app-setup-picker]');
    await expect(picker.getByRole('checkbox', { checked: true }), id).toHaveCount(1);
    await expect(picker.getByRole('checkbox', { name, exact: true }), id).toBeChecked();
    const text = await picker.getByRole('textbox', { name: 'Setup prompt' }).inputValue();
    expect(text, id).toContain(`### ${name}`);
    expect(text, id).toContain(promptMarker(prompt));
    await expect(picker.locator('[data-app-guides] a'), id).toHaveAttribute('href', `/docs/setup/${id}`);
  }
});

test('several ids, unknown ids and the docs root all preselect from the agents query', async ({ page }) => {
  for (const path of ['/docs/get-started', '/docs']) {
    await page.goto(`${path}?agents=claude,nope,slack,,slack,github`);
    const picker = page.locator('[data-app-setup-picker]');
    await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(3);
    for (const name of ['Claude', 'Slack', 'GitHub']) await expect(picker.getByRole('checkbox', { name, exact: true })).toBeChecked();
    const text = await picker.getByRole('textbox', { name: 'Setup prompt' }).inputValue();
    for (const name of ['Claude', 'Slack', 'GitHub']) expect(text).toContain(`### ${name}`);
    await expect(picker).toBeInViewport();
  }
  await page.goto('/docs/get-started?agents=nope');
  await expect(page.locator('[data-app-setup-picker]').getByRole('checkbox', { checked: true })).toHaveCount(0);
});

test('the agents query works in every locale', async ({ page }) => {
  for (const locale of locales) {
    await page.goto(`${localize(locale, '/docs/get-started')}?agents=claude,slack`);
    const picker = page.locator('[data-app-setup-picker]');
    await expect(picker.getByRole('checkbox', { checked: true }), locale).toHaveCount(2);
    await expect(picker.getByRole('checkbox', { name: 'Slack', exact: true }), locale).toBeChecked();
    expect(await picker.getByRole('textbox').inputValue(), locale).toContain('### Slack');
  }
  await page.goto('/zh-Hans/docs/get-started?agents=claude,slack');
  await expect(page.locator('#nd-page h1')).toHaveText('开始使用');
  await expect(page.locator('[data-app-setup-picker] [data-app-guides] a')).toHaveCount(2);
  await page.goto('/zh-Hans/docs?agents=claude,slack');
  await expect(page.locator('[data-app-setup-picker]').getByRole('checkbox', { checked: true })).toHaveCount(2);
});
