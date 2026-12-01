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
  await page.locator('[data-site-footer] a[href$="/docs/get-started"]').first().click();
  await expect(page).toHaveURL(/\/docs\/get-started$/);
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
  await expect(loop).toHaveAttribute('data-phase', 'fold', { timeout: 15_000 });
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await expect(loop).toHaveAttribute('data-phase', 'talks');
  await page.waitForTimeout(60_000);
  await page.evaluate(() => {
    const node = document.querySelector('[data-awwwb]')!;
    const log: [string, number][] = [];
    Object.assign(window, { swbPhases: log });
    new MutationObserver(() => log.push([node.getAttribute('data-phase')!, performance.now()])).observe(node, { attributes: true, attributeFilter: ['data-phase'] });
    log.push(['restore', performance.now()]);
  });
  await setHidden(false);
  await page.waitForTimeout(13_000);
  const phases = await page.evaluate(() => (window as unknown as { swbPhases: [string, number][] }).swbPhases);
  const [, start] = phases[0];
  const steps = phases.slice(1).filter(([phase], i, all) => i === 0 || all[i - 1][0] !== phase);
  expect(steps.map(([phase]) => phase).slice(0, 4)).toEqual(['fold', 'close', 'pick', 'talks']);
  expect(steps[0][1] - start).toBeGreaterThan(4000);
  for (let i = 1; i < 4; i++) expect(steps[i][1] - steps[i - 1][1]).toBeGreaterThan(900);
});

const sampler = () => {
  const reset = () => { (window as unknown as { swbLine: object }).swbLine = { frames: 0, blank: 0, run: 0, maxRun: 0, shows: 0, was: false, away: 0 }; };
  reset();
  Object.assign(window, { swbLineReset: reset });
  const scaleY = (el: Element) => {
    const m = (el as HTMLElement).style.transform.match(/scale\(([^,)]+)(?:,\s*([^)]+))?\)/);
    return m ? Number(m[2] ?? m[1]) : 1;
  };
  const frame = () => {
    const s = (window as unknown as { swbLine: { frames: number; blank: number; run: number; maxRun: number; shows: number; was: boolean; away: number } }).swbLine;
    const root = document.querySelector<HTMLElement>('[data-awwwb]');
    if (root && root.getClientRects().length) {
      s.frames++;
      let ink: boolean, talks = false;
      if (!('ready' in root.dataset)) ink = talks = getComputedStyle(root.querySelector('.swb-awwwb-sizer')!).visibility !== 'hidden';
      else {
        const w = root.querySelector<SVGPathElement>('[data-spring]')!, t = root.querySelector<HTMLElement>('[data-talks]')!;
        talks = t.style.opacity === '1' && scaleY(t) > .03;
        ink = talks || (w.style.opacity !== '0' && (w.getAttribute('d') ?? '').length > 5 && scaleY(w) > .03);
      }
      if (talks && !s.was) s.shows++;
      s.was = talks;
      if (!talks) s.away++;
      if (ink) s.run = 0;
      else { s.blank++; s.run++; s.maxRun = Math.max(s.maxRun, s.run); }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};
const line = (page: Page) => page.evaluate(() => (window as unknown as { swbLine: { frames: number; blank: number; maxRun: number; shows: number; away: number } }).swbLine);

test('line 1 always shows ink between the marks across three cycles', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(sampler);
  await page.goto('/');
  await page.waitForTimeout(3 * 11_200 + 500);
  const stats = await line(page);
  expect(stats.frames).toBeGreaterThan(1000);
  expect(stats.maxRun).toBeLessThanOrEqual(1);
  expect(stats.shows).toBeGreaterThanOrEqual(3);
});

test('talks to shows from the first frame and holds until the first fold on every entry', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(sampler);
  const first = async () => {
    await page.waitForTimeout(4000);
    const stats = await line(page);
    expect(stats.frames).toBeGreaterThan(100);
    expect(stats.shows).toBe(1);
    expect(stats.away).toBe(0);
    expect(stats.maxRun).toBeLessThanOrEqual(1);
  };
  await page.goto('/');
  await first();
  await page.goto('/docs');
  await page.goBack();
  await expect(page.locator('[data-awwwb]')).toBeVisible();
  await page.evaluate(() => (window as unknown as { swbLineReset: () => void }).swbLineReset());
  await first();
  await page.goto('/docs');
  await page.evaluate(() => (window as unknown as { swbLineReset: () => void }).swbLineReset());
  await page.locator('#nd-nav [data-header-item="brand"]').click();
  await expect(page.locator('[data-awwwb]')).toBeVisible();
  await first();
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });
  test('the server renders line 1 as the loop first frame, A talks to B', async ({ page }) => {
    await page.goto('/');
    const frame = page.locator('[data-awwwb] .swb-awwwb-sizer');
    await expect(frame).toBeVisible();
    await expect(frame.locator('.swb-mark-tile')).toHaveCount(2);
    for (const mark of await frame.locator('.swb-mark-tile').all()) await expect(mark).toBeVisible();
    await expect(frame).toHaveText('talks to');
    await expect(page.locator('[data-awwwb] [data-talks]')).toBeHidden();
  });
});

test('the header SwwwB grows from its rest pixels in one layer and keeps one nav gap before Docs', async ({ page, viewport }) => {
  test.skip(viewport!.width < 1024, 'the nav links show on desktop');
  await page.goto('/');
  await expect(page.locator(word)).toHaveAttribute('data-www', 'rest');
  const read = () => page.evaluate((selector) => {
    const svg = document.querySelector(selector)!;
    const rows = svg.querySelectorAll('[data-w]');
    const docs = document.querySelector('#nd-nav [data-header-item="docs"]')!;
    const range = document.createRange();
    range.selectNodeContents(docs);
    return { rows: rows.length, w: rows[0].getBoundingClientRect().width, b: svg.querySelector('[data-b]')!.getBoundingClientRect().right, docs: range.getBoundingClientRect().left };
  }, word);
  const rest = await read();
  const box = (await brandBox(page))!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  let peak = rest;
  for (let i = 0; i < 60; i++) {
    const now = await read();
    expect(now.rows).toBe(1);
    expect(now.w).toBeGreaterThanOrEqual(rest.w - .5);
    expect(now.b).toBeGreaterThanOrEqual(rest.b - .5);
    expect(now.docs).toBe(rest.docs);
    if (now.b > peak.b) peak = now;
    await page.waitForTimeout(16);
  }
  const full = await read();
  expect(Math.abs(full.docs - full.b - 22)).toBeLessThanOrEqual(1);
  await page.locator('#nd-nav [data-header-item="docs"]').click();
  await expect(page).toHaveURL(/\/docs$/);
  for (let i = 0; i < 30; i++) {
    const now = await read();
    expect(now.rows).toBe(1);
    expect(now.w).toBeGreaterThanOrEqual(rest.w - .5);
    await page.waitForTimeout(16);
  }
});
