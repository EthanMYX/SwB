import { expect, test } from '@playwright/test';

const redirects: [from: string, to: string][] = [
  ['/docs/connect?agents=slack,discord', '/docs/get-started?agents=slack,discord'],
  ['/de/docs/connect?agents=telegram', '/de/docs/get-started?agents=telegram'],
  ['/zh-Hant/docs/connect?agents=capy,nope', '/zh-Hant/docs/get-started?agents=capy,nope'],
  ['/docs/setup?agents=claude,slack', '/docs/get-started?agents=claude,slack'],
  ['/ja/docs/blocks?agents=github', '/ja/docs/get-started?agents=github'],
  ['/connect?agents=slack', '/docs/get-started?agents=slack'],
  ['/setup?agents=codex,muse', '/docs/get-started?agents=codex,muse'],
  ['/ko/connect', '/ko/docs/get-started'],
  ['/setup/slack', '/docs/setup/slack'],
  ['/fr/setup/discord', '/fr/docs/setup/discord'],
  ['/docs/setup', '/docs/connect'],
  ['/docs/setup/capy', '/docs/setup/capy-captain'],
  ['/es/docs/setup/webhook', '/es/docs/setup/webhooks'],
  ['/docs/setup/gemini-cli', '/docs/setup/antigravity-cli'],
  ['/docs/blocks/matrix', '/docs/setup/matrix'],
  ['/zh-Hans/docs/blocks/imessage', '/zh-Hans/docs/setup/imessage'],
];

for (const [from, to] of redirects) {
  test(`${from} redirects to ${to}`, async ({ request }) => {
    const response = await request.get(from, { maxRedirects: 0 });
    expect(response.status(), from).toBeGreaterThanOrEqual(300);
    expect(response.status(), from).toBeLessThan(400);
    const location = new URL(response.headers().location, 'http://swb.test');
    expect(decodeURIComponent(location.pathname + location.search)).toBe(to);
  });
}

for (const path of ['/docs/connect', '/docs/get-started', '/docs/setup/slack', '/docs/v1.1/setup/slack', '/docs/v1.0/install']) {
  test(`${path} serves its page`, async ({ request }) => {
    expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200);
  });
}

test('an old Connect link opens Get started with its known apps selected', async ({ page }) => {
  await page.goto('/docs/connect?agents=chatgpt-dots,capy,nope,gemini-cli');
  await expect(page).toHaveURL((url) => url.pathname === '/docs/get-started' && url.searchParams.get('agents') === 'chatgpt-dots,capy,nope,gemini-cli');
  const picker = page.locator('[data-app-setup-picker]');
  await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(3);
  for (const name of ['ChatGPT dots', 'Capy Captains', 'Antigravity CLI']) await expect(picker.getByRole('checkbox', { name, exact: true })).toBeChecked();
  await expect(picker).toBeInViewport();
});
