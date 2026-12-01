import { expect, test, type Page } from '@playwright/test';

async function placement(page: Page) {
  const popover = page.locator('[data-address-popover]');
  await expect(popover).toBeVisible();
  await popover.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
  return page.evaluate(() => {
    const box = document.querySelector('[data-address-popover]')!.getBoundingClientRect();
    const trigger = document.querySelector('[data-set-address][aria-expanded="true"]')!.getBoundingClientRect();
    const article = document.querySelector('#nd-page')!;
    const style = getComputedStyle(article);
    const frame = article.getBoundingClientRect();
    return {
      left: box.left, right: box.right, top: box.top, width: box.width,
      triggerLeft: trigger.left, triggerBottom: trigger.bottom,
      columnLeft: frame.left + parseFloat(style.paddingLeft), columnRight: frame.right - parseFloat(style.paddingRight),
      scroll: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

function expectInColumn(box: Awaited<ReturnType<typeof placement>>, phone: boolean, where: string) {
  expect(box.left, where).toBeGreaterThanOrEqual(box.columnLeft - 0.5);
  expect(box.right, where).toBeLessThanOrEqual(box.columnRight + 0.5);
  expect(Math.abs(box.top - box.triggerBottom - 4), where).toBeLessThanOrEqual(0.5);
  expect(box.scroll, where).toBe(0);
  if (phone) expect(Math.abs(box.width - (box.columnRight - box.columnLeft)), where).toBeLessThanOrEqual(0.5);
}

test('the address popover opens under its button inside the content column', async ({ page }) => {
  const phone = page.viewportSize()!.width < 640;
  await page.goto('/docs/get-started');
  await page.locator('[data-set-address="inline"]').click();
  const inline = await placement(page);
  expectInColumn(inline, phone, 'inline button');
  expect(Math.abs(inline.left - inline.triggerLeft), 'inline button start').toBeLessThanOrEqual(0.5);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-address-popover]')).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('[data-address-note] a').click();
  const notice = await placement(page);
  expectInColumn(notice, phone, 'notice link');
  expect(Math.abs(notice.left - notice.triggerLeft), 'notice link start').toBeLessThanOrEqual(0.5);
  await page.goto('/docs/connect');
  await page.locator('[data-set-address=""]:visible').first().click();
  expectInColumn(await placement(page), phone, 'page action');
});
