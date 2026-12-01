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

const faces = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.swb-hero-grid [data-mark]')]
  .filter((node) => node.getClientRects().length)
  .map((node) => node.getAttribute('data-mark')!));

const slots = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.swb-hero-headline .swb-headline-line, [data-awwwb]')]
  .filter((node) => node.getClientRects().length)
  .map((node) => { const { left, top } = node.getBoundingClientRect(); return [Math.round(left), Math.round(top)]; }));

const agentLabels = heroApps.filter(({ kind }) => heroAgents.includes(kind)).map(({ label }) => label);
const pairOf = (heading: string) => heading.replace(/ in real time$/, '').split(' talks to ');

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('the headline pair flips in place to other agents', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const first = await read(page);
  expect(first.heading).toBe('Claude talks to ChatGPT in real time');
  const at = await slots(page);
  const headings = new Set([first.heading]);
  let properties: string[] = [];
  for (let step = 0; step < 120; step++) {
    await page.clock.runFor(250);
    headings.add((await read(page)).heading);
    expect(await slots(page)).toEqual(at);
    if (!properties.length) {
      properties = await page.evaluate(() => document.getAnimations()
        .filter((animation) => (animation.effect as KeyframeEffect).target?.closest('.swb-hero-grid'))
        .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap(Object.keys)));
    }
  }
  expect(headings.size).toBeGreaterThan(2);
  for (const heading of headings) for (const name of pairOf(heading)) expect(agentLabels).toContain(name);
  expect(properties.length).toBeGreaterThan(0);
  expect(properties.filter((key) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(key))).toEqual([]);
});

test('no mark shows twice in the hero at any moment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  let flipping = 0;
  for (let step = 0; step < 300; step++) {
    await page.clock.runFor(100);
    const now = await faces(page);
    expect(now.length - new Set(now).size).toBe(0);
    if (now.length > 28) flipping++;
  }
  expect(flipping).toBeGreaterThan(20);
});

test('the rosette flips every mark into view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const seen = new Set(await faces(page));
  for (let step = 0; step < 120; step++) {
    await page.clock.runFor(1000);
    (await faces(page)).forEach((kind) => seen.add(kind));
  }
  expect(heroApps.map(({ kind }) => kind).filter((kind) => !seen.has(kind))).toEqual([]);
});

test('hero tiles and headline marks link to Get started with the face they show', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const [prefix, slot] of [['', 'a'], ['/de', 'b']]) {
    await page.goto(prefix + '/');
    await page.locator('[data-hero-slot="' + slot + '"]:visible').click();
    await expect(page).toHaveURL(new RegExp(prefix + '/docs/get-started\\?agents=(claude|chatgpt)$'));
  }
  await page.goto('/');
  const before = await read(page);
  let flipped = -1;
  for (let step = 0; step < 40 && flipped < 0; step++) {
    await page.clock.runFor(250);
    flipped = (await read(page)).cells.findIndex((label, i) => label !== before.cells[i]);
  }
  expect(flipped).toBeGreaterThanOrEqual(0);
  await page.clock.runFor(1000);
  const cell = page.locator('.swb-hex:visible [data-cell="' + flipped + '"]');
  const label = (await cell.getAttribute('aria-label'))!;
  const id = (await cell.getAttribute('href'))!.split('agents=')[1];
  expect(heroApps.find((app) => app.label === label)).toBeTruthy();
  await cell.click();
  await expect(page).toHaveURL(new RegExp('/docs/get-started\\?agents=' + id + '$'));
});

test('returning to a hidden tab resumes calmly without a burst of flips', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.clock.runFor(5000);
  const hidden = (value: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await hidden(true);
  await page.clock.runFor(60_000);
  const back = await page.evaluate(() => {
    const starts: [number, string][] = [];
    (window as unknown as { starts: typeof starts }).starts = starts;
    const note = (node: Node) => {
      if (!(node instanceof HTMLElement) || !node.classList.contains('swb-cell-in')) return;
      const host = node.closest('[data-cell], [data-hero-slot]')!;
      if (host.getClientRects().length) starts.push([performance.now(), host.getAttribute('data-cell') ?? 'slot-' + host.getAttribute('data-hero-slot')]);
    };
    new MutationObserver((records) => records.forEach((record) => {
      note(record.target);
      record.addedNodes.forEach(note);
    })).observe(document.querySelector('.swb-hero-grid')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    return performance.now();
  });
  await hidden(false);
  for (let step = 0; step < 150; step++) {
    await page.clock.runFor(100);
    expect(await page.locator('.swb-hero-grid .swb-cell-in:visible').count()).toBeLessThanOrEqual(5);
    const shown = await faces(page);
    expect(shown.length - new Set(shown).size).toBe(0);
  }
  const starts = await page.evaluate(() => (window as unknown as { starts: [number, string][] }).starts);
  expect(starts.filter(([time]) => time - back <= 2000).length).toBeLessThanOrEqual(2);
  const last = new Map<string, number>();
  for (const [time, tile] of starts) {
    if (last.has(tile)) expect(time - last.get(tile)!).toBeGreaterThanOrEqual(3000);
    last.set(tile, time);
  }
  expect(starts.length).toBeGreaterThan(10);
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
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const before = await read(page);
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
  await page.locator('footer').scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => document.querySelector('.swb-hero-grid')!.getBoundingClientRect().bottom < 0)).toBe(true);
  await expect.poll(async () => {
    const first = JSON.stringify(await read(page));
    await page.clock.runFor(2500);
    return JSON.stringify(await read(page)) === first;
  }).toBe(true);
  const before = await read(page);
  await page.clock.runFor(20_000);
  expect(await read(page)).toEqual(before);
});
