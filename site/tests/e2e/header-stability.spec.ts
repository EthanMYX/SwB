import { expect, test, type Page } from '@playwright/test';

const pages = ['/', '/docs/install', '/docs/get-started', '/about', '/zh-Hans', '/zh-Hans/docs/install', '/de/about'];

function headerBoxes(page: Page) {
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('#nd-nav, #nd-nav [data-header-controls], #nd-nav [data-header-item]')]
    .filter((node) => node.getClientRects().length && !['docs', 'setup', 'about'].includes(node.dataset.headerItem ?? ''))
    .map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [node.dataset.headerItem ?? (node.id || 'controls'), [x, y, width, height].map((value) => Math.round(value * 2) / 2)];
    })));
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    test(`every header element keeps one box on every page at ${width}px in ${scheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      let reference: Record<string, number[]> | undefined;
      for (const path of pages) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        const boxes = await headerBoxes(page);
        expect(Object.keys(boxes), `${width}px ${path}`).toContain('version');
        reference ??= boxes;
        expect(boxes, `${width}px ${path}`).toEqual(reference);
      }
      if (width < 640) return;
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      for (const [item, url] of [['docs', /\/docs$/], ['about', /\/about$/], ['setup', /\/docs\/setup$/]] as const) {
        await page.locator(`#nd-nav [data-header-item="${item}"]`).click();
        await expect(page).toHaveURL(url);
        await page.waitForTimeout(300);
        expect(await headerBoxes(page), `${width}px client ${item}`).toEqual(reference);
      }
      await page.locator('#nd-nav [data-header-item="brand"]').click();
      await expect(page).toHaveURL(/\/$/);
      await page.waitForTimeout(300);
      expect(await headerBoxes(page), `${width}px client home`).toEqual(reference);
    });
  }
}

test('the header causes zero layout shift on load', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { swbHeaderShift: number }).swbHeaderShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; sources: { node: Node | null }[] })[]) {
        if (entry.sources.some(({ node }) => node instanceof Element && node.closest('#nd-nav'))) (window as unknown as { swbHeaderShift: number }).swbHeaderShift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  for (const path of pages) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { swbHeaderShift: number }).swbHeaderShift), path).toBe(0);
  }
});
