import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

const grid = '[data-deploy-grid]';

test('the run columns share one structure at 1440px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const locale of locales) {
    await page.goto(localize(locale, '/'));
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.locator(grid).evaluate((node) => {
      const box = (element: Element) => element.getBoundingClientRect();
      const options = [...node.querySelectorAll('[data-deploy-option]')];
      return {
        children: options.map((option) => [...option.children].map((child) => child.tagName + ':' + child.getAttribute('data-deploy-primary') + ':' + child.getAttribute('data-deploy-secondary'))),
        widths: options.map((option) => box(option).width),
        primary: options.map((option) => box(option.querySelector('[data-deploy-primary]')!).top),
        ends: options.map((option) => box(option.querySelector('[data-deploy-secondary] > :last-child')!).bottom),
        hug: [...node.querySelectorAll('[data-deploy-command]')].map((frame) => {
          const style = getComputedStyle(frame);
          const content = [...frame.children].filter((child) => child.tagName !== 'BUTTON').reduce((sum, child) => sum + box(child).height + parseFloat(getComputedStyle(child).marginBottom), 0);
          return box(frame).height - content - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
        }),
        rows: [...node.querySelectorAll('[data-deploy-secondary] a')].map((link) => box(link).height),
        titles: options.map((option) => box(option.querySelector('h3')!).top),
        subtitles: node.querySelectorAll('[data-block-header], [data-block-guides], [data-deploy-option] > p').length,
      };
    });
    const where = locale;
    expect(layout.children.every((children) => children.length === 3 && children[0].startsWith('H3'))).toBe(true);
    expect(layout.widths.length).toBe(3);
    expect(Math.max(...layout.widths) - Math.min(...layout.widths), where).toBeLessThanOrEqual(1);
    expect(new Set(layout.primary).size, where).toBe(1);
    expect(new Set(layout.ends).size, where).toBe(1);
    for (const extra of layout.hug) expect(Math.abs(extra), where).toBeLessThanOrEqual(0.5);
    expect(layout.rows).toHaveLength(4);
    expect(new Set(layout.rows).size, where).toBe(1);
    expect(new Set(layout.titles).size, where).toBe(1);
    expect(layout.subtitles, where).toBe(0);
  }
});

test('each arrow matches whether the link stays on the site', async ({ page }) => {
  for (const locale of locales) {
    await page.goto(localize(locale, '/'));
    const links = await page.locator(`${grid} a`).evaluateAll((nodes) => nodes.map((node) => ({
      href: node.getAttribute('href')!,
      arrow: node.querySelector('svg:last-child')!.getAttribute('class')!,
    })));
    expect(links).toHaveLength(7);
    for (const { href, arrow } of links) {
      expect(arrow.includes('lucide-arrow-right'), `${locale} ${href}`).toBe(href.startsWith('/'));
      expect(arrow.includes('lucide-arrow-up-right'), `${locale} ${href}`).toBe(!href.startsWith('/'));
    }
  }
});

test('the computer column switches between uvx and pipx at one block height', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const block = page.locator(`${grid} [data-deploy-tabs]`);
  await expect(block.getByRole('tab')).toHaveText(['uvx', 'pipx']);
  await expect(block.getByRole('tab', { name: 'uvx' })).toHaveAttribute('aria-selected', 'true');
  const height = (await block.boundingBox())!.height;
  await block.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('uvx swb.one up');
  await block.getByRole('tab', { name: 'pipx' }).click();
  await expect(block.getByRole('tab', { name: 'pipx' })).toHaveAttribute('aria-selected', 'true');
  expect((await block.boundingBox())!.height).toBe(height);
  await block.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('pipx install swb.one && swb up');
});

for (const width of [390, 320]) {
  test(`the run section fits ${width}px in every locale and stacks in one order`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const locale of locales) {
      await page.goto(localize(locale, '/'));
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), locale).toBe(true);
      const layout = await page.locator(grid).evaluate((node) => {
        const box = (element: Element) => element.getBoundingClientRect();
        const options = [...node.querySelectorAll('[data-deploy-option]')].map(box);
        const overflow = [...node.querySelectorAll('[data-deploy-option] *:not(pre *)')].filter((element) => {
          const { right, left, width } = box(element);
          return width > 0 && (right > box(node).right + 1 || left < box(node).left - 1);
        }).length;
        const clipped = [...node.querySelectorAll('pre, a')].filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'auto').length;
        return { columns: getComputedStyle(node).gridTemplateColumns.split(' ').length, tops: options.map((option) => option.top), widths: options.map((option) => option.width), overflow, clipped };
      });
      expect(layout.columns, locale).toBe(1);
      expect(layout.tops, locale).toEqual([...layout.tops].sort((a, b) => a - b));
      expect(new Set(layout.widths).size, locale).toBe(1);
      expect(layout.overflow, locale).toBe(0);
      expect(layout.clipped, locale).toBe(0);
    }
  });
}

test('the computer column keeps the tabs and command centred in the block at 1440px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const block = page.locator(`${grid} [data-deploy-tabs]`);
  for (const tab of ['uvx', 'pipx']) {
    await block.getByRole('tab', { name: tab }).click();
    const gaps = await block.evaluate((frame) => {
      const box = frame.getBoundingClientRect();
      const command = document.createRange();
      command.selectNodeContents(frame.querySelector('pre:not(.invisible)')!);
      return { top: frame.querySelector('[role="tablist"]')!.getBoundingClientRect().top - box.top, bottom: box.bottom - command.getBoundingClientRect().bottom };
    });
    expect(Math.abs(gaps.top - gaps.bottom), tab).toBeLessThanOrEqual(2);
    expect(gaps.top, tab).toBeGreaterThan(8);
  }
});
