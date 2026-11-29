import { expect, test } from '@playwright/test';

test('SwB 1.1 preview serves direct docs URLs and the release anchors', async ({ request }) => {
  const direct = { maxRedirects: 0, headers: { 'Accept-Language': 'en' } };
  for (const [slug, anchors] of [
    ['blocks/coding-agents', ['claude-code-channel']],
    ['config', ['owner-messages']],
    ['first-run', ['get-a-public-address']],
    ['setup/slack', ['bot-and-your-account', 'your-account-only']],
  ] as const) {
    const path = `/docs/v1.1/${slug}`;
    const response = await request.get(path, direct);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    for (const anchor of anchors) {
      expect(html, `${path}#${anchor}`).toContain(`id="${anchor}"`);
    }
  }
  for (const lang of ['en', 'de', 'es', 'fr', 'ja', 'ko', 'zh-Hans', 'zh-Hant']) {
    const path = `${lang === 'en' ? '' : `/${lang}`}/docs/v1.1/install`;
    const response = await request.get(path, direct);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html, path).toContain(`<html lang="${lang}"`);
    expect(html, path).toMatch(/<meta name="robots" content="noindex[^"]*"\s*\/?\s*>/);
  }
});

test('public docs stay on SwB 1.0 and leave the preview out of discovery', async ({ page, request }) => {
  const direct = { maxRedirects: 0, headers: { 'Accept-Language': 'en' } };
  const latest = await request.get('/docs', direct);
  const pinned = await request.get('/docs/v1.0', direct);
  expect(latest.status()).toBe(200);
  expect(pinned.status()).toBe(200);
  const content = await latest.text();
  expect(await pinned.text()).toBe(content);
  expect(content).not.toContain('name="robots" content="noindex');
  for (const path of ['/sitemap.xml', '/llms.txt']) {
    const response = await request.get(path, direct);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).not.toContain('/docs/v1.1');
  }
  await page.goto('/docs');
  const version = page.getByRole('button', { name: 'Docs version 1.0' });
  await version.click();
  const options = page.getByRole('dialog', { name: 'Docs version' });
  await expect(options.getByRole('button', { name: '1.0 latest' })).toHaveAttribute('aria-current', 'true');
  await expect(options.getByText('1.1', { exact: true })).toHaveCount(0);
});
