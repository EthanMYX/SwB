import { expect, test, type Page } from '@playwright/test';
import { observeLayoutShifts } from './layout-shifts';

const word = '#nd-nav [data-brand-word]';

async function record(page: Page) {
  await page.evaluate((selector) => {
    const log: string[] = [];
    Object.assign(window, { swbBrandLog: log });
    const watch = () => {
      const node = document.querySelector(selector);
      if (!node) return;
      log.push(node.getAttribute('data-www')!);
      new MutationObserver(() => log.push(node.getAttribute('data-www')!)).observe(node, { attributes: true, attributeFilter: ['data-www'] });
    };
    watch();
    new MutationObserver((changes) => { if (changes.some((c) => [...c.addedNodes].some((n) => n instanceof Element && n.querySelector?.(selector)))) watch(); })
      .observe(document.body, { childList: true, subtree: true });
  }, word);
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { swbBrandLog: string[] }).swbBrandLog);
const brandBox = (page: Page) => page.locator('#nd-nav [data-header-item="brand"]').boundingBox();

test('the header SwB springs out on first load and settles to SwB', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  await expect(page.locator('#nd-nav [data-header-item="brand"]')).toHaveAccessibleName('SwB');
});

test('the header SwB springs on client navigation and settles after the new page loads', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  await page.evaluate(observeLayoutShifts);
  const before = await brandBox(page);
  await record(page);
  await page.locator('[data-site-footer] a[href$="/docs"]').first().click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest', { timeout: 5000 });
  expect(await log(page)).toContain('out');
  expect(await brandBox(page)).toEqual(before);
  const shifts = await page.evaluate(() => (window as unknown as { swbLayoutShifts: { sources: { node?: string }[] }[] }).swbLayoutShifts);
  expect(shifts.filter(({ sources }) => sources.some(({ node }) => node?.includes('data-brand-word') || node?.includes('nd-nav')))).toEqual([]);
});

test('hover and keyboard focus stretch the header SwB and leaving springs it back', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 768, 'Hover runs on pointer layouts');
  await page.goto('/about');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  const before = await brandBox(page);
  await page.locator('#nd-nav [data-header-item="brand"]').hover();
  await expect(page.locator(word)).toHaveAttribute('data-www', 'out');
  expect(await brandBox(page)).toEqual(before);
  await page.mouse.move(700, 600);
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  await page.locator('#nd-nav [data-header-item="brand"]').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'out');
  await page.keyboard.press('Tab');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
});

test('hover then click keeps the header SwB stretched until the home page loads', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 768, 'Hover runs on pointer layouts');
  await page.goto('/about');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  await page.locator('#nd-nav [data-header-item="brand"]').hover();
  await expect(page.locator(word)).toHaveAttribute('data-www', 'out');
  await record(page);
  await page.route('**/*', async (route) => {
    if (route.request().headers()['rsc']) await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.locator('#nd-nav [data-header-item="brand"]').click();
  await page.mouse.move(700, 600);
  await page.waitForTimeout(300);
  expect(await page.locator(word).getAttribute('data-www')).toBe('out');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest', { timeout: 5000 });
  const states = await log(page);
  expect(states.slice(0, states.lastIndexOf('rest')).every((state) => state === 'out')).toBe(true);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the header SwB, the AwwwB loop and the footer stay still', async ({ page }) => {
    await page.goto('/');
    await record(page);
    await page.locator('[data-site-footer] a[href$="/about"]').first().click();
    await expect(page).toHaveURL(/\/about$/);
    await page.waitForTimeout(500);
    expect(await log(page)).not.toContain('out');
    await page.goto('/');
    const loop = page.locator('[data-awwwb]');
    await loop.scrollIntoViewIfNeeded();
    const first = await loop.screenshot();
    await page.waitForTimeout(3500);
    expect((await loop.screenshot()).equals(first)).toBe(true);
  });
});

test('the AwwwB headline never shares a mark with the rosette', async ({ page }) => {
  await page.goto('/?slow=1');
  await page.locator('[data-awwwb]').scrollIntoViewIfNeeded();
  const seen: string[][] = [];
  for (let i = 0; i < 44; i++) {
    const marks = await page.evaluate(() => {
      const hero = [...document.querySelectorAll('.swb-hex [data-mark]')].map((node) => node.getAttribute('data-mark')!);
      const loop = [...document.querySelectorAll('[data-awwwb] [data-mark]')].map((node) => node.getAttribute('data-mark')!);
      return { loop, hero };
    });
    expect(new Set(marks.loop).size).toBe(2);
    expect(marks.loop.filter((kind) => marks.hero.includes(kind))).toEqual([]);
    seen.push(marks.loop);
    await page.waitForTimeout(500);
  }
  expect(new Set(seen.map((pair) => pair.join())).size).toBeGreaterThan(1);
});

test('the footer wordmark is decoration at the bottom of every page', async ({ page }) => {
  for (const path of ['/', '/docs/install', '/about']) {
    await page.goto(path);
    const mark = page.locator('[data-footer-word]');
    await expect(mark).toHaveAttribute('aria-hidden', 'true');
    const box = await mark.boundingBox();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const scroll = await page.evaluate(() => scrollY);
    expect(height - (scroll + box!.y + box!.height)).toBeLessThanOrEqual(32);
  }
});

test('a long hidden tab resumes with one clean AwwwB cycle and no burst', async ({ page, viewport }) => {
  test.skip(viewport?.width !== 1440, 'Runs once in the 1440 project');
  test.setTimeout(120_000);
  await page.goto('/');
  const loop = page.locator('[data-awwwb]');
  await loop.scrollIntoViewIfNeeded();
  await expect(loop).toHaveAttribute('data-phase', 'open', { timeout: 15_000 });
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await expect(loop).toHaveAttribute('data-phase', 'rest');
  await page.waitForTimeout(60_000);
  await page.evaluate(() => {
    const node = document.querySelector('[data-awwwb]')!;
    const log: [string, number][] = [];
    Object.assign(window, { swbPhases: log });
    new MutationObserver(() => log.push([node.getAttribute('data-phase')!, performance.now()])).observe(node, { attributes: true, attributeFilter: ['data-phase'] });
    log.push(['restore', performance.now()]);
  });
  await setHidden(false);
  await page.waitForTimeout(11_000);
  const phases = await page.evaluate(() => (window as unknown as { swbPhases: [string, number][] }).swbPhases);
  const [, start] = phases[0];
  const steps = phases.slice(1).filter(([phase], i, all) => i === 0 || all[i - 1][0] !== phase);
  expect(steps.map(([phase]) => phase).slice(0, 5)).toEqual(['open', 'talks', 'www', 'close', 'rest']);
  expect(steps[0][1] - start).toBeGreaterThan(900);
  for (let i = 1; i < 5; i++) expect(steps[i][1] - steps[i - 1][1]).toBeGreaterThan(900);
});
