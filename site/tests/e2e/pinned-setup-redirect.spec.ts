import { expect, test } from '@playwright/test';

const headers = { 'Accept-Language': 'en' };

test('serves an existing pinned setup page from the pinned tree', async ({ request }) => {
  const response = await request.get('/docs/v1.1/setup/slack', { maxRedirects: 0, headers });
  expect(response.status()).toBe(200);
  expect(new URL(response.url()).pathname).toBe('/docs/v1.1/setup/slack');
});

for (const [prefix, id] of [['', 'cmux'], ['', 'claude-code'], ['/ja', 'devin'], ['/zh-Hans', 'codex']]) {
  test(`redirects the missing pinned page ${prefix}/docs/v1.1/setup/${id} to the latest page`, async ({ request }) => {
    const response = await request.get(`${prefix}/docs/v1.1/setup/${id}`, { maxRedirects: 0, headers });
    expect(response.status()).toBe(308);
    const target = new URL(response.headers().location, 'https://swb.one').pathname;
    expect(target).toBe(`${prefix}/docs/setup/${id}`);
    const latest = await request.get(target, { maxRedirects: 0, headers });
    expect(latest.status()).toBe(200);
  });
}

test('keeps a page missing from both trees at 404', async ({ request }) => {
  const response = await request.get('/docs/v1.1/setup/no-such-app', { maxRedirects: 0, headers });
  expect(response.status()).toBe(404);
});
