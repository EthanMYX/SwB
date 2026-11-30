import { expect, test } from '@playwright/test';

const mark = '[data-footer-word] svg:visible';

for (const path of ['/', '/docs/install']) {
  test(`the footer wordmark ink aligns with the header content on ${path}`, async ({ page }) => {
    await page.goto(path);
    const word = page.locator(mark);
    await word.scrollIntoViewIfNeeded();
    await expect(word).toBeInViewport({ ratio: .99 });

    const edges = await word.evaluate((svg) => {
      const container = document.querySelector('#nd-nav > .swb-container')!;
      const content = container.getBoundingClientRect();
      const style = getComputedStyle(container);
      const left = svg.querySelector('[data-s]')!.getBoundingClientRect().left;
      const right = svg.querySelector('[data-b]')!.getBoundingClientRect().right;
      return {
        left,
        right,
        viewport: document.documentElement.clientWidth,
        contentLeft: content.left + parseFloat(style.paddingLeft),
        contentRight: content.right - parseFloat(style.paddingRight),
      };
    });
    expect(Math.abs(edges.left - edges.contentLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(edges.right - edges.contentRight)).toBeLessThanOrEqual(1);
    expect(edges.left).toBeGreaterThanOrEqual(0);
    expect(edges.right).toBeLessThanOrEqual(edges.viewport);
  });
}

test('hover morphs the w row while every frame keeps the terminal ink pinned', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const word = page.locator(mark);
  await word.scrollIntoViewIfNeeded();
  const ws = word.locator('[data-w]');
  const index = Math.floor(await ws.count() / 2);
  const target = ws.nth(index);
  const box = (await target.boundingBox())!;

  const sample = word.evaluate(async (svg, index) => {
    const terminals = [...svg.querySelectorAll('[data-s], [data-b]')];
    const ws = [...svg.querySelectorAll('[data-w]')];
    const bounds = () => terminals.flatMap((node) => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      return [left, top, right, bottom];
    });
    const before = bounds();
    const wWidth = ws[index].getBoundingClientRect().width;
    const farWidth = ws[0].getBoundingClientRect().width;
    let terminalMovement = 0, expansion = 0, compression = 0, activeSince = 0;
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        const current = bounds();
        if (!activeSince && ws[index].classList.contains('swb-www')) activeSince = now;
        terminalMovement = Math.max(terminalMovement, ...current.map((edge, i) => Math.abs(edge - before[i])));
        expansion = Math.max(expansion, ws[index].getBoundingClientRect().width - wWidth);
        compression = Math.max(compression, farWidth - ws[0].getBoundingClientRect().width);
        if (activeSince ? now - activeSince < 900 : now - start < 5000) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    return { terminalMovement, expansion, compression };
  }, index);

  await expect.poll(async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    return target.getAttribute('class');
  }, { timeout: 4000 }).toBe('swb-www');
  const result = await sample;
  expect(result.terminalMovement).toBeLessThanOrEqual(.5);
  expect(result.expansion).toBeGreaterThan(1);
  expect(result.compression).toBeGreaterThan(1);
});
