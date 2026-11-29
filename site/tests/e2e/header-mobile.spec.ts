import { expect, test } from '@playwright/test';
import { locales, localize, type Locale } from '../../lib/i18n';

test.skip(({ viewport }) => viewport?.width !== 390, 'Mobile header coverage runs in the 390 project');

const sheetLabels = {
  en: ['Version', 'Language', 'GitHub', 'Address'],
  'zh-Hans': ['版本', '语言', 'GitHub', '地址'],
  'zh-Hant': ['版本', '語言', 'GitHub', '網址'],
  es: ['Versión', 'Idioma', 'GitHub', 'Dirección'],
  fr: ['Version', 'Langue', 'GitHub', 'Adresse'],
  de: ['Version', 'Sprache', 'GitHub', 'Adresse'],
  ko: ['버전', '언어', 'GitHub', '주소'],
  ja: ['バージョン', '言語', 'GitHub', 'アドレス'],
} satisfies Record<Locale, string[]>;

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [390, 360, 320]) {
    test(`mobile header holds the brand, search and menu with roomy targets at ${width}px in ${colorScheme}`, async ({ page }) => {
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
            const shown = (element: Element) => element.getClientRects().length > 0;
            const visible = [...controls.querySelectorAll(':scope > [data-header-item]')].filter(shown);
            const interactive = [...nav.querySelectorAll('a, button')].filter(shown);
            const boxes = visible.map((item) => {
              const { x, y, width, height } = (item.querySelector('button') ?? item).getBoundingClientRect();
              return { x, y, width, height };
            });
            const brandBox = brand.getBoundingClientRect();
            const navBox = nav.getBoundingClientRect();
            return {
              brandParts: { mark: brand.querySelectorAll('img.swb-mark').length, wordmark: brand.textContent?.trim() },
              interactive: interactive.map((item) => item.getAttribute('data-header-item') ?? item.closest('[data-header-item]')?.getAttribute('data-header-item')),
              items: visible.map((item) => item.getAttribute('data-header-item')),
              boxes,
              brandHeight: brandBox.height,
              gap: boxes[1].x - (boxes[0].x + boxes[0].width),
              fits: document.documentElement.scrollWidth <= window.innerWidth && [header, nav, brand, controls].every((element) =>
                element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight),
              within: boxes.every(({ x, y, width, height }) =>
                x >= brandBox.right && x + width <= navBox.right && y >= navBox.top && y + height <= navBox.bottom),
              tabs: ['docs', 'setup', 'about'].map((id) => nav.querySelector(`[data-header-item="${id}"]`)).filter((tab) => tab && shown(tab)).length,
            };
          });

          expect(layout.brandParts, path).toEqual({ mark: 1, wordmark: 'SwB' });
          expect(layout.interactive, path).toEqual(['brand', 'search-icon', 'menu']);
          expect(layout.items, path).toEqual(['search-icon', 'menu']);
          expect(layout.tabs, path).toBe(0);
          for (const box of layout.boxes) {
            expect(box.width, path).toBeGreaterThanOrEqual(44);
            expect(box.height, path).toBeGreaterThanOrEqual(44);
          }
          expect(layout.brandHeight, path).toBeGreaterThanOrEqual(28);
          expect(layout.gap, path).toBeGreaterThanOrEqual(8);
          expect(layout.fits, `${path} content fits its header boxes`).toBe(true);
          expect(layout.within, `${path} controls fit to the right of the brand`).toBe(true);
          reference ??= layout.boxes;
          expect(layout.boxes, path).toEqual(reference);
        }
      }
    });
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [390, 320]) {
    test(`mobile menu sheet lists the version, language, GitHub and address items at ${width}px in ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });

      for (const lang of locales) {
        const path = localize(lang, '/docs/install');
        expect((await page.goto(path))?.ok(), path).toBe(true);
        await page.locator('#nd-nav [data-header-item="menu"]').click();
        const sheet = page.locator('[data-header-sheet]');
        await expect(sheet, path).toBeVisible();
        const items = sheet.locator('[data-sheet-item]');
        await expect(items, path).toHaveCount(4);
        await expect(items.locator('[data-sheet-label]'), path).toHaveText(sheetLabels[lang]);

        const geometry = await sheet.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const cells = [...element.querySelectorAll('[data-sheet-item]')].map((item) => {
            const { x, y, width, height } = item.getBoundingClientRect();
            const label = item.querySelector('[data-sheet-label]')!;
            return { x, y, width, height, fits: label.scrollWidth <= label.clientWidth };
          });
          return {
            inside: box.left >= 0 && box.right <= window.innerWidth,
            noScroll: document.documentElement.scrollWidth <= window.innerWidth,
            cells,
          };
        });
        expect(geometry.inside, path).toBe(true);
        expect(geometry.noScroll, path).toBe(true);
        expect(new Set(geometry.cells.map(({ y }) => Math.round(y))).size, `${path} items share one row`).toBe(1);
        for (const cell of geometry.cells) {
          expect(cell.width, path).toBeGreaterThanOrEqual(44);
          expect(cell.height, path).toBeGreaterThanOrEqual(44);
          expect(cell.fits, `${path} label fits`).toBe(true);
        }
      }
    });
  }
}
