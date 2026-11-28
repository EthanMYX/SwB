import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

test.skip(({ viewport }) => viewport?.width !== 390, 'Mobile header coverage runs in the 390 project');

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [390, 360, 320]) {
    test(`mobile header fits and spaces its controls evenly at ${width}px in ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });

      for (const lang of locales) {
        let reference: unknown;
        for (const route of ['/', '/docs/install']) {
          const path = localize(lang, route);
          expect((await page.goto(path))?.ok(), path).toBe(true);
          await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
          await page.evaluate(() => document.fonts.ready);

          const layout = await page.locator('#nd-nav').evaluate((header) => {
            const nav = header.querySelector('nav')!;
            const brand = nav.querySelector('[data-header-item="brand"]')!;
            const controls = nav.querySelector('[data-header-controls]')!;
            const visible = [...controls.querySelectorAll(':scope > [data-header-item]')].filter((item) => item.getClientRects().length);
            const buttons = visible.map((item) => item.querySelector('button') ?? item);
            const version = controls.querySelector('[data-header-item="version"]')!;
            const boxes = buttons.map((button) => {
              const { x, y, width, height } = button.getBoundingClientRect();
              return { x, y, width, height };
            });
            const versionText = document.createRange();
            versionText.selectNodeContents(version.querySelector('span > span')!);
            const glyphs = buttons.map((button) => {
              const { left, right } = button.querySelector('svg')!.getBoundingClientRect();
              return { left: button === version ? versionText.getBoundingClientRect().left : left, right };
            });
            const navBox = nav.getBoundingClientRect();
            const brandBox = brand.getBoundingClientRect();
            return {
              items: visible.map((item) => item.getAttribute('data-header-item')),
              boxes,
              gaps: boxes.slice(1).map(({ x }, index) => x - (boxes[index].x + boxes[index].width)),
              glyphGaps: glyphs.slice(1).map(({ left }, index) => left - glyphs[index].right),
              fits: document.documentElement.scrollWidth <= window.innerWidth && [header, nav, brand, controls, ...buttons, ...version.querySelectorAll('span')].every((element) =>
                element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight),
              withinNav: boxes.every(({ x, y, width, height }) =>
                x >= brandBox.right && x + width <= navBox.right && y >= navBox.top && y + height <= navBox.bottom),
            };
          });

          const { items, boxes, gaps, glyphGaps, fits, withinNav } = layout;
          expect(items, path).toEqual(['search-icon', 'version', 'address', 'language', 'github', 'menu']);
          expect(Math.min(...gaps), path).toBeGreaterThanOrEqual(0);
          expect(Math.max(...gaps), path).toBeLessThanOrEqual(0.5);
          expect(Math.max(...glyphGaps) - Math.min(...glyphGaps), `${path} glyph spacing`).toBeLessThanOrEqual(2);
          const size = boxes[0].width;
          expect(size, path).toBeGreaterThanOrEqual(40);
          for (const [index, box] of boxes.entries()) {
            expect(box.height, path).toBe(size);
            expect(box.y, path).toBe(boxes[0].y);
            if (items[index] !== 'version') expect(box.width, path).toBe(size);
          }
          expect(fits, `${path} content fits its header boxes`).toBe(true);
          expect(withinNav, `${path} controls fit to the right of the brand`).toBe(true);
          reference ??= boxes;
          expect(boxes, path).toEqual(reference);
        }
      }
    });
  }
}
