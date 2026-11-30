import { expect, test, type Page } from '@playwright/test';
import { heroAgents, heroApps } from '../../lib/live';

const read = (page: Page) => page.evaluate(() => {
  const hex = [...document.querySelectorAll('.swb-hex')].find((node) => node.getClientRects().length)!;
  const label = (node: Element) => node.getAttribute('aria-label')!;
  return {
    heading: document.querySelector('#landing-heading')!.getAttribute('aria-label')!,
    cells: [...hex.querySelectorAll('.swb-cell')].map(label),
  };
});

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('the headline pair trades places with two rosette cells', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const before = await read(page);
  expect(before.heading).toBe('Claude talks to ChatGPT in real time');
  let after = before;
  for (let step = 0; step < 20 && after.heading === before.heading; step++) {
    await page.clock.runFor(1000);
    after = await read(page);
  }
  const moved = ['Claude', 'ChatGPT'].map((label) => after.cells.indexOf(label));
  expect(moved.every((i) => i >= 0)).toBe(true);
  expect(after.heading).toBe(before.cells[moved[0]] + ' talks to ' + before.cells[moved[1]] + ' in real time');
  const agents = heroApps.filter(({ kind }) => heroAgents.includes(kind)).map(({ label }) => label);
  expect(agents).toContain(before.cells[moved[0]]);
  expect(agents).toContain(before.cells[moved[1]]);
  expect(new Set(after.cells).size).toBe(after.cells.length);
  const properties = await page.evaluate(() => document.getAnimations()
    .filter((animation) => (animation.effect as KeyframeEffect).target?.closest('.swb-hero-grid'))
    .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap(Object.keys)));
  expect(properties.length).toBeGreaterThan(0);
  expect(properties.filter((key) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(key))).toEqual([]);
  await page.clock.runFor(3000);
  await expect(page.locator('.swb-ghost')).toHaveCount(0);
});

test('reduced motion holds the first pair and every cell', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const before = await read(page);
  await page.clock.runFor(20_000);
  expect(await read(page)).toEqual(before);
});

test('the hero pauses while the tab is hidden', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const before = await read(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(20_000);
  expect(await read(page)).toEqual(before);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(12_000);
  expect((await read(page)).heading).not.toBe(before.heading);
});

test('the hero pauses while it is scrolled off screen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const before = await read(page);
  await page.locator('footer').scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => document.querySelector('.swb-hero-grid')!.getBoundingClientRect().bottom < 0)).toBe(true);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.clock.runFor(20_000);
  expect(await read(page)).toEqual(before);
});
