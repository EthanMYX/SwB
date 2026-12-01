import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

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

for (const lang of locales) {
  test(lang + ' sidebar group labels sit inside the indent guide like their rows', async ({ page }) => {
    await page.goto(localize(lang, '/docs/get-started'));
    const mobile = page.viewportSize()!.width < 768;
    if (mobile) await page.locator('[data-docs-actions] button[aria-controls="nd-sidebar-mobile"]').click();
    const root = page.locator(mobile ? '#nd-sidebar-mobile' : '#nd-sidebar');
    const label = root.locator('[data-sidebar-group]').first();
    await expect(label).toBeVisible();
    const offsets = await label.evaluate((node) => {
      const row = node.parentElement!.querySelector('a')!;
      const start = (element: Element) => element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingInlineStart);
      return { label: start(node), row: start(row) };
    });
    expect(Math.abs(offsets.label - offsets.row)).toBeLessThanOrEqual(1);
  });
}
