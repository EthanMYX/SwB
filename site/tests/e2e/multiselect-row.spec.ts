import { expect, test, type Page } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

const picker = '[data-app-setup-picker]';

async function tick(page: Page, count?: number) {
  const labels = page.locator(`${picker} label`);
  const total = count ?? (await labels.count());
  for (let index = 0; index < total; index++) await labels.nth(index).click();
}

for (const width of [1440, 390, 320]) {
  test(`every ticked tile shows one selected border and keeps its name inside at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const locale of ['en', 'de'] as const) {
      await page.goto(localize(locale, '/docs/get-started'));
      await page.evaluate(() => document.fonts.ready);
      await tick(page);
      const tiles = await page.locator(`${picker} label`).evaluateAll((nodes) => nodes.map((node) => {
        const tile = node.getBoundingClientRect();
        const name = node.querySelector('[data-app-picker-name]')!;
        const style = getComputedStyle(node);
        return {
          title: node.getAttribute('title'), text: name.textContent, selected: node.getAttribute('data-selected'),
          border: style.borderTopColor === (() => {
            const probe = document.body.appendChild(document.createElement('span'));
            probe.style.color = 'var(--color-fd-foreground)';
            const color = getComputedStyle(probe).color;
            probe.remove();
            return color;
          })(), ticks: node.querySelectorAll('svg.lucide-check').length,
          inside: name.getBoundingClientRect().right <= tile.right - 1,
        };
      }));
      expect(tiles.length).toBeGreaterThan(40);
      for (const tile of tiles) {
        expect(tile.selected, `${locale} ${tile.text}`).toBe('true');
        expect(tile.border, `${locale} ${tile.text} selected border`).toBe(true);
        expect(tile.ticks, `${locale} ${tile.text} no tick`).toBe(0);
        expect(tile.inside, `${locale} ${width}px ${tile.text} name inside`).toBe(true);
        expect(tile.title, `${locale} ${tile.text}`).toBe(tile.text);
      }
    }
  });
}

for (const width of [1440, 390, 320]) {
  test(`the action row label links to the right page and stays on one line at ${width}px in every locale`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const locale of locales) {
      await page.goto(localize(locale, '/docs/get-started'));
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('[data-app-view]')).toHaveCount(0);
      for (const count of [1, 5]) {
        await page.goto(localize(locale, '/docs/get-started'));
        await page.evaluate(() => document.fonts.ready);
        await tick(page, count);
        const label = page.locator('[data-app-view]');
        await expect(label).toHaveCount(1);
        if (count === 1) await expect(label).toHaveAttribute('href', (await page.locator('[data-app-guides] a').first().getAttribute('href'))!);
        else await expect(label).toHaveAttribute('aria-expanded', 'false');
        const layout = await page.locator('[data-app-actions]').evaluate((row) => {
          const link = row.querySelector('[data-app-view]')!;
          const rowBox = row.getBoundingClientRect();
          const box = link.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(link);
          return {
            lines: range.getClientRects().length, text: link.textContent, rowHeight: rowBox.height,
            inside: box.left >= rowBox.left && box.right <= rowBox.right + 0.5,
            rightGap: rowBox.right - box.right,
            marksRightGap: rowBox.right - row.querySelector('[data-app-guides]')!.getBoundingClientRect().right,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        const where = `${locale} ${width}px ${count} apps`;
        expect(layout.lines, where).toBe(1);
        expect(layout.inside, where).toBe(true);
        expect(layout.overflow, where).toBe(false);
        if (width >= 1024) expect(layout.rowHeight, where).toBeLessThanOrEqual(54);
        else expect(Math.abs(layout.rightGap - layout.marksRightGap), where).toBeLessThanOrEqual(1);
      }
    }
  });
}

test('the label opens the single app guide and shows the full combined prompt', async ({ page }) => {
  await page.goto('/docs/get-started?agents=slack');
  await expect(page.locator('[data-app-view]')).toHaveText('Click to view full instructions');
  await expect(page.locator('[data-app-view]')).toHaveAttribute('href', '/docs/setup/slack');
  await page.locator('[data-app-view]').click();
  await expect(page).toHaveURL('/docs/setup/slack');
  await page.goto('/docs/get-started?agents=slack,discord,telegram,matrix,github');
  const prompt = page.getByRole('textbox', { name: 'Setup prompt' });
  const before = (await prompt.boundingBox())!.height;
  const label = page.locator('[data-app-view]');
  await label.click();
  await expect(label).toHaveAttribute('aria-expanded', 'true');
  const after = (await prompt.boundingBox())!.height;
  expect(after).toBeGreaterThan(before);
  expect(await prompt.evaluate((node) => node.scrollHeight <= node.clientHeight + 1)).toBe(true);
  await label.click();
  await expect(label).toHaveAttribute('aria-expanded', 'false');
  expect((await prompt.boundingBox())!.height).toBe(before);
  await expect(page.locator('[data-app-guides] a[href="/docs/setup/slack"]')).toHaveCount(1);
});
