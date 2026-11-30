import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';
import { heroCopy } from '../../lib/landing-copy';

const cells = (page: import('@playwright/test').Page) => page.locator('.swb-hex:visible .swb-cell');

test('the rosette holds every app once around the hub with even gaps', async ({ page, viewport }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await expect(cells(page)).toHaveCount(25);
  const layout = await page.evaluate(() => {
    const hex = [...document.querySelectorAll('.swb-hex')].find((node) => node.getClientRects().length)!;
    const box = (node: Element) => node.getBoundingClientRect();
    const marks = [...hex.querySelectorAll('.swb-cell')].map(box);
    const hub = box(hex.querySelector('.swb-cell-hub')!);
    const center = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2];
    const gaps = marks.flatMap((a, i) => marks.slice(i + 1).map((b) => Math.hypot(center(a)[0] - center(b)[0], center(a)[1] - center(b)[1]) - a.width));
    const hubGaps = marks.map((a) => Math.hypot(center(a)[0] - center(hub)[0], center(a)[1] - center(hub)[1]) - a.width / 2 - hub.width / 2);
    return {
      size: marks[0].width,
      sizes: [...new Set(marks.map(({ width }) => Math.round(width)))],
      gap: Math.min(...gaps),
      hubGap: Math.min(...hubGaps),
      left: Math.min(...marks.map(({ left }) => left)),
      right: Math.max(...marks.map(({ right }) => right)),
      labels: [...hex.querySelectorAll('.swb-cell')].map((node) => node.getAttribute('aria-label')),
      width: innerWidth,
    };
  });
  const gap = viewport!.width < 640 ? 10 : 14;
  expect(layout.sizes).toHaveLength(1);
  expect(layout.gap).toBeCloseTo(gap, 0);
  expect(layout.hubGap).toBeCloseTo(gap, 0);
  expect(new Set(layout.labels).size).toBe(25);
  expect(layout.labels).not.toContain('Claude');
  expect(layout.labels).not.toContain('ChatGPT');
  expect(layout.left).toBeGreaterThanOrEqual(16);
  expect(layout.right).toBeLessThanOrEqual(layout.width - 16);
});

test('the desktop rosette lines up with the header edge and sits 24px below the text centre', async ({ page, viewport }) => {
  test.skip(viewport!.width < 1024, 'Desktop alignment runs in the 1440 project');
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const { right, github, hub, text } = await page.evaluate(() => {
    const marks = [...document.querySelectorAll('.swb-hex .swb-cell')].map((node) => node.getBoundingClientRect()).filter(({ width }) => width);
    return {
      right: Math.max(...marks.map(({ right }) => right)),
      github: document.querySelector('[data-header-item="github"]')!.getBoundingClientRect().right,
      hub: (({ top, bottom }) => (top + bottom) / 2)(document.querySelector('.swb-hex .swb-cell-hub')!.getBoundingClientRect()),
      text: (document.querySelector('.swb-hero-lead')!.getBoundingClientRect().top + document.querySelector('[data-hero-license]')!.getBoundingClientRect().bottom) / 2,
    };
  });
  expect(Math.abs(right - github)).toBeLessThanOrEqual(1);
  expect(hub - text).toBeCloseTo(24, -1);
});

for (const lang of locales) {
  test(lang + ' hero copy fits and keeps each stacked line on one row', async ({ page }) => {
    for (const width of [320, 390, 768, 1024, 1440, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(localize(lang, '/'));
      await page.evaluate(() => document.fonts.ready);
      const at = lang + ' at ' + width + 'px';
      const result = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        lines: [...document.querySelectorAll('.swb-hero-sub > span:not(:first-child)')].map((node) => ({
          text: node.textContent, rows: node.getClientRects().length, height: node.getBoundingClientRect().height,
          line: parseFloat(getComputedStyle(node).lineHeight),
        })),
        headline: [...document.querySelectorAll('.swb-headline-line')].map((line) => {
          const tops = (line.children.length ? [...line.children] : [line]).map((child) => Math.round(child.getBoundingClientRect().top + child.getBoundingClientRect().height / 2));
          return { text: line.textContent, rows: new Set(tops).size, height: line.getBoundingClientRect().height, size: parseFloat(getComputedStyle(line).fontSize) };
        }),
        copy: (() => {
          const column = document.querySelector('.swb-hero-copy')!.getBoundingClientRect();
          return [...document.querySelectorAll('.swb-hero-copy *')].filter((node) => {
            const { left, right, width } = node.getBoundingClientRect();
            return width && (left < Math.max(0, column.left) - 1 || right > Math.min(innerWidth, column.right) + 1);
          }).map((node) => node.textContent?.slice(0, 30));
        })(),
      }));
      expect(result.overflow, at).toBe(false);
      expect(result.copy, at).toEqual([]);
      expect(result.lines.map(({ text }) => text), at).toEqual(heroCopy[lang].without);
      for (const { text, rows, height, size } of result.headline) {
        expect(rows, at + ' ' + text).toBe(1);
        expect(height, at + ' ' + text).toBeLessThan(size * 1.5);
      }
      for (const { text, height, line } of result.lines) expect(height, at + ' ' + text).toBeLessThan(line * 1.5);
    }
  });
}

test('the header is clear at the top and gains its background after scrolling', async ({ page }) => {
  await page.goto('/');
  const header = page.locator('#nd-nav');
  await expect(header).toHaveAttribute('data-top', '');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('border-bottom-width', '0px');
  await page.mouse.wheel(0, 600);
  await expect(header).not.toHaveAttribute('data-top');
  await expect(header).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('border-bottom-width', '0px');
});
