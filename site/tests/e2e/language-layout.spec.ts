import { expect, test } from '@playwright/test';
import { headerControl } from './header-controls';

test('the language dropdown shows native names and saves the selection', async ({ page, context }) => {
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'zh-TW' });
  await page.goto('/zh-Hans/docs/install?from=language#install-and-start');
  const trigger = () => headerControl(page, 'language');
  await expect((await trigger()).locator('svg.lucide-languages')).toHaveCount(1);
  await (await trigger()).click();
  const menu = page.getByRole('dialog').last();
  for (const name of ['English', '简体中文', '繁體中文', 'Español', 'Français', 'Deutsch', '한국어', '日本語']) {
    await expect(menu.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await menu.getByRole('button', { name: '繁體中文', exact: true }).click();
  await expect(page).toHaveURL(/\/zh-Hant\/docs\/install\?from=language#install-and-start$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
  const cookie = (await context.cookies()).find(({ name }) => name === 'swb-locale');
  expect(cookie).toMatchObject({ value: 'zh-Hant', path: '/', sameSite: 'Lax' });
  expect(cookie!.expires - Date.now() / 1000).toBeGreaterThan(31_535_900);

  await page.waitForLoadState('load');
  await expect(async () => {
    if (!(await menu.isVisible())) await (await trigger()).click();
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 5000 });
  await menu.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/install\?from=language#install-and-start$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect((await context.cookies()).find(({ name }) => name === 'swb-locale')?.value).toBe('en');
});

test('localized shared navigation fits at 390px, 1024px and 1440px', async ({ page }) => {
  for (const path of ['/', '/zh-Hans', '/zh-Hant', '/es', '/fr', '/de', '/ko', '/ja']) {
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const entries = await page.locator('#nd-nav [data-header-item]:visible').evaluateAll((links) => links.map((link) => {
        const box = link.getBoundingClientRect();
        return box.left >= 0 && box.right <= window.innerWidth && link.scrollWidth <= link.clientWidth + 1;
      }));
      expect(entries.every(Boolean), `${path} at ${width}px`).toBe(true);
      await (await headerControl(page, 'language')).click();
      const options = page.getByRole('dialog').last().getByRole('button');
      await expect(options).toHaveCount(8);
      for (const option of await options.all()) {
        expect(await option.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      }
    }
  }
});
