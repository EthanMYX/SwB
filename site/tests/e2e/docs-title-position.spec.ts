import { expect, test } from '@playwright/test';

const pages = ['/docs/get-started', '/docs/setup/claude-code', '/docs/how-it-works', '/docs/faq', '/docs/about'];

test('every docs page keeps its title at the same height and shows a breadcrumb', async ({ page }) => {
  const tops: Record<string, number> = {};
  for (const path of pages) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.swb-docs-breadcrumb')).toBeVisible();
    tops[path] = (await page.locator('#nd-page h1').boundingBox())!.y;
  }
  expect(new Set(Object.values(tops)).size, JSON.stringify(tops)).toBe(1);
});
