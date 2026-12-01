import { expect, test, type Page } from '@playwright/test';

const chrome = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => {
  const style = getComputedStyle(node);
  return { background: style.backgroundColor, filter: style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter') };
});
const alpha = (color: string) => Number(color.match(/\/\s*([\d.]+)\)/)?.[1] ?? 1);

for (const engine of ['chromium', 'webkit'] as const) for (const scheme of ['light', 'dark'] as const) {
  test(`${engine} ${scheme} header, toc bar and menus share one opaque backdrop while scrolling`, async ({ playwright, viewport, baseURL }) => {
    const browser = await playwright[engine].launch();
    const page = await browser.newPage({ viewport: viewport!, colorScheme: scheme, baseURL });
    for (const path of ['/', '/docs/get-started']) {
      await page.goto(path);
      await page.mouse.wheel(0, 700);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
      await expect(page.locator('#nd-nav')).not.toHaveAttribute('data-top');
      const header = await chrome(page, '#nd-nav');
      expect(alpha(header.background)).toBeGreaterThanOrEqual(.9);
      expect(header.filter).toContain('blur(20px)');
      if (path !== '/' && viewport!.width < 1280) expect(await chrome(page, '[data-toc-popover] > header')).toEqual(header);
      const trigger = page.locator(viewport!.width < 768 ? '#nd-nav [data-header-item="menu"]' : '#nd-nav [data-header-item="language"]');
      await trigger.click();
      await expect(page.locator('[data-radix-popper-content-wrapper] > [data-state="open"]')).toBeVisible();
      expect(await chrome(page, '[data-radix-popper-content-wrapper] > [data-state="open"]')).toEqual(header);
      await page.keyboard.press('Escape');
    }
    await browser.close();
  });
}

test('the language menu is as wide as its longest label and aligns to its trigger', async ({ page, viewport }) => {
  test.skip(viewport!.width < 768, 'the desktop header shows the language trigger');
  await page.goto('/docs/get-started');
  const trigger = page.locator('#nd-nav [data-header-item="language"]');
  await trigger.click();
  const menu = page.locator('[data-swb-language]');
  await expect(menu).toBeVisible();
  const [box, button] = [(await menu.boundingBox())!, (await trigger.boundingBox())!];
  const longest = Math.max(...await menu.locator('button[lang]').evaluateAll((nodes) => nodes.map((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().width;
  })));
  expect(box.width).toBeLessThanOrEqual(longest + 40);
  expect(Math.abs(box.x + box.width - (button.x + button.width))).toBeLessThanOrEqual(1);
});
