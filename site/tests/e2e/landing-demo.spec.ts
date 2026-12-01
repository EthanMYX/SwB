import { expect, test, type Page } from '@playwright/test';
import { observeLayoutShifts, readLayoutShifts } from './layout-shifts';
import { exchangeScenes } from '../../lib/exchange-copy';
import { setupIdsFrom } from '../../lib/setup-links';

const BEAT = 2800;
const TYPING = 700;
const FIRST = 600;
const sendAt = (turn: number) => FIRST + TYPING + turn * BEAT;
const counts = (page: Page) => page.locator('.swb-win-live').evaluateAll((nodes) => nodes.map((node) => node.querySelectorAll('.swb-win-message').length));
const inView = async (page: Page) => {
  await page.locator('.swb-exchange').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect(page.locator('.swb-exchange[data-playing]')).toHaveCount(1);
};


function firstMessageGaps(windows: Element[]) {
  return windows.map((window) => window.querySelector('.swb-win-live .swb-win-message')!.getBoundingClientRect().top -
    window.querySelector('.swb-win-bar')!.getBoundingClientRect().bottom);
}

test.describe('server-rendered demo', () => {
  test.use({ javaScriptEnabled: false, reducedMotion: 'no-preference' });

  test('starts each transcript 10px below the header', async ({ page }) => {
    await page.goto('/');
    const windows = page.locator('.swb-win');
    await expect(windows).toHaveCount(exchangeScenes.length);
    await expect(windows.first().locator('.swb-win-live .swb-win-message').first()).toBeVisible();
    expect(await windows.evaluateAll(firstMessageGaps)).toEqual(Array(exchangeScenes.length).fill(10));
  });
});

test('six demo windows keep the section and every window fixed over ten seconds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(observeLayoutShifts);
  await page.route('**/_next/static/media/jetbrains_mono*.woff2', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 650));
    await route.continue();
  });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const demo = page.locator('#landing-demos').locator('..');
  const windows = demo.locator('.swb-win');
  await expect(windows).toHaveCount(6);
  await expect(demo.locator('button, [role="tablist"]')).toHaveCount(0);
  await expect(windows.first().locator('.swb-win-live .swb-win-message').first()).toBeVisible();

  const sample = () => demo.evaluate((section) => {
    const rect = (node: Element) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    const windows = [...section.querySelectorAll('.swb-win')];
    return {
      section: rect(section),
      windows: windows.map(rect),
      titleBars: windows.map((window) => rect(window.querySelector('.swb-win-bar')!)),
    };
  });

  const baseline = await sample();
  expect(baseline.windows.every(({ height }) => height === 256)).toBe(true);
  expect(baseline.titleBars.every(({ height }) => height === 56)).toBe(true);
  const deadline = Date.now() + 10_000;
  do {
    await page.waitForTimeout(125);
    const current = await sample();
    expect(current).toEqual(baseline);
  } while (Date.now() < deadline);
  const shifts = await page.evaluate(readLayoutShifts);
  expect(shifts.reduce((total, shift) => total + shift.value, 0), JSON.stringify(shifts, null, 2)).toBe(0);
});

test('Simplified Chinese dark landing at 1024px has zero page-wide CLS at load and during playback', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1000 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await page.addInitScript(observeLayoutShifts);
  await page.clock.install();
  await page.goto('/zh-Hans');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const demo = page.locator('.swb-exchange');
  const windows = demo.locator('.swb-win');
  await expect(windows).toHaveCount(exchangeScenes.length);
  expect(await windows.evaluateAll(firstMessageGaps)).toEqual(Array(exchangeScenes.length).fill(10));
  await page.evaluate(() => document.fonts.ready);
  const expectZeroCLS = async () => {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const shifts = await page.evaluate(readLayoutShifts);
    expect(shifts.reduce((total, shift) => total + shift.value, 0), JSON.stringify(shifts, null, 2)).toBe(0);
  };
  await expectZeroCLS();
  await inView(page);
  const transcript = windows.first().locator('.swb-win-live');
  const messages = transcript.locator('.swb-win-message');
  await expect(messages).toHaveCount(4);
  await page.clock.runFor(sendAt(0) + 100);
  await expect(messages).toHaveCount(5);
  await expect(messages.last().locator('p:last-child')).toHaveText(exchangeScenes[0].messages[0][1]['zh-Hans']);
  await expect.poll(() => transcript.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expectZeroCLS();
});

test('the grid sends one message per beat, one window at a time, after a typing lead-in', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/');
  await inView(page);
  await page.clock.runFor(250);
  let previous = await counts(page);
  expect(previous).toEqual(exchangeScenes.map(({ messages }) => messages.length));
  await expect(page.locator('.swb-win-typing')).toHaveCount(0);
  let elapsed = 250;
  for (let turn = 0; turn < exchangeScenes.length * 2; turn++) {
    const target = turn % exchangeScenes.length;
    await page.clock.runFor(sendAt(turn) - TYPING + 50 - elapsed);
    elapsed = sendAt(turn) - TYPING + 50;
    const typing = page.locator('.swb-win-typing');
    await expect(typing).toHaveCount(1);
    await expect(page.locator('.swb-win').nth(target).locator('.swb-win-typing')).toHaveCount(1);
    expect(await counts(page)).toEqual(previous);
    await page.clock.runFor(TYPING);
    elapsed += TYPING;
    await expect(typing).toHaveCount(0);
    const next = previous.map((count, i) => i === target ? count + 1 : count);
    expect(await counts(page), `turn ${turn}`).toEqual(next);
    const { messages } = exchangeScenes[target];
    await expect(page.locator('.swb-win-live').nth(target).locator('.swb-win-message').last().locator('p:last-child'))
      .toHaveText(messages[(next[target] - 1) % messages.length][1].en);
    previous = next;
  }
});

test('the grid pauses off screen and in a hidden tab', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/');
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 320 });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator('.swb-exchange[data-playing]')).toHaveCount(0);
  await page.clock.runFor(BEAT * 8);
  const full = exchangeScenes.map(({ messages }) => messages.length);
  expect(await counts(page)).toEqual(full);
  await inView(page);
  await page.clock.runFor(sendAt(0) + 50);
  expect((await counts(page))[0]).toBe(full[0] + 1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('.swb-exchange[data-playing]')).toHaveCount(0);
  const paused = await counts(page);
  await page.clock.runFor(BEAT * 8);
  expect(await counts(page)).toEqual(paused);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(BEAT + 50);
  expect((await counts(page))[1]).toBe(full[1] + 1);
});

test('demo grid changes from one to two to three columns at 900px and 1280px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const grid = page.locator('.swb-exchange');
  for (const [width, columns] of [[390, 1], [899, 1], [900, 2], [1024, 2], [1279, 2], [1280, 3], [1440, 3]]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(columns);
  }
});

test('every window starts full, then new messages fade and rise 8px while the oldest glide out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/');
  await inView(page);
  const body = page.locator('.swb-win-live').first();
  const messages = body.locator('.swb-win-message');
  await expect(messages).toHaveCount(exchangeScenes[0].messages.length);
  expect(await body.evaluate((node) => node.scrollTop)).toBe(0);
  const fill = await page.locator('.swb-win-live').evaluateAll((bodies) => bodies.map((node) => {
    const last = [...node.querySelectorAll('.swb-win-message')].at(-1)!.getBoundingClientRect().bottom;
    return node.getBoundingClientRect().bottom - last;
  }));
  for (const gap of fill) expect(gap).toBeLessThanOrEqual(48);
  const positions = body.evaluate((node) => new Promise<number[]>((resolve) => {
    const samples: number[] = [];
    node.addEventListener('scroll', () => samples.push(node.scrollTop));
    node.addEventListener('scrollend', () => resolve(samples), { once: true });
  }));
  await page.clock.runFor(sendAt(0) + 10);
  await expect(messages).toHaveCount(exchangeScenes[0].messages.length + 1);
  const entry = await messages.last().evaluate((message) => {
    const track = message.getAnimations()[0].effect as KeyframeEffect;
    return { start: track.getKeyframes()[0], duration: track.getTiming().duration };
  });
  expect(entry).toMatchObject({ duration: 350, start: { opacity: '0', transform: 'translateY(8px)', easing: 'ease-out' } });
  const samples = await positions;
  const bottom = samples.at(-1)!;
  expect(bottom).toBeGreaterThan(0);
  expect(samples.some((position) => position > 0 && position < bottom)).toBe(true);
});

test('each overflowing demo keeps its last message within 24px of the bottom during playback', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const windows = page.locator('.swb-win-live');
  await expect(windows).toHaveCount(6);
  await inView(page);
  await page.clock.runFor(sendAt(exchangeScenes.length * 4) + 100);
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => windows.evaluateAll((bodies) => bodies.map((body) => {
      const messages = body.querySelectorAll('.swb-win-message');
      const gap = body.getBoundingClientRect().bottom - messages[messages.length - 1].getBoundingClientRect().bottom;
      return body.scrollTop > 0 && gap >= 0 && gap <= 24;
    })), `${width}px overflowing transcripts and bottom gaps`).toEqual(Array(exchangeScenes.length).fill(true));
  }
});

test('every demo window links to setup for exactly its apps in each locale', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(exchangeScenes.filter(({ apps }) => apps.length === 3).length).toBeGreaterThanOrEqual(3);
  for (const { app, apps, messages } of exchangeScenes) {
    expect(new Set([app, ...messages.flatMap(([speaker]) => speaker === 'you' ? [] : [speaker])])).toEqual(new Set(apps));
    expect(setupIdsFrom(apps)).toHaveLength(apps.length);
  }
  for (const [prefix, label, lang] of [['', 'Set this up', 'en'], ['/zh-Hans', '设置', 'zh-Hans'], ['/zh-Hant', '設定', 'zh-Hant'], ['/ko', '설정', 'ko'], ['/ja', 'セットアップ', 'ja']] as const) {
    await page.goto(`${prefix}/`);
    for (const { app, apps, title } of exchangeScenes) {
      const window = page.locator(`[data-exchange-window="${app}"]`);
      await expect(window.locator('[data-exchange-title]')).toHaveText(title[lang]);
      await expect(window.locator('[data-exchange-apps] .swb-win-avatar')).toHaveCount(apps.length);
      const link = window.locator('.swb-win-bar').getByRole('link', { name: label });
      await expect(link).toBeVisible();
      const href = new URL((await link.getAttribute('href'))!, page.url());
      expect(href.pathname).toBe(`${prefix}/docs/get-started`);
      expect(href.searchParams.get('agents')).toBe(setupIdsFrom(apps).join(','));
      await expect(link.locator('svg')).toHaveCSS('width', '14px');
    }
  }
});

test('each demo title fits two lines beside a one-line setup label at every target width', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/', '/zh-Hans', '/zh-Hant', '/de', '/ja', '/ko']) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const bars = await page.locator('.swb-win-bar').evaluateAll((nodes) => nodes.map((bar) => {
        const title = bar.querySelector('[data-exchange-title]') as HTMLElement;
        const link = bar.querySelector('a')!;
        const label = link.querySelector('span')!;
        const range = document.createRange();
        range.selectNodeContents(label);
        return {
          title: title.textContent,
          titleLines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
          labelLines: new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size,
          clipped: title.scrollHeight > title.clientHeight + 1,
          titleRight: title.getBoundingClientRect().right,
          linkLeft: link.getBoundingClientRect().left,
          linkRight: link.getBoundingClientRect().right,
          barRight: bar.getBoundingClientRect().right,
          barBottom: bar.getBoundingClientRect().bottom,
          titleBottom: title.getBoundingClientRect().bottom,
        };
      }));
      expect(bars).toHaveLength(exchangeScenes.length);
      for (const bar of bars) {
        const at = `${path} at ${width}px: ${bar.title}`;
        expect(bar.titleLines, at).toBeLessThanOrEqual(2);
        expect(bar.labelLines, at).toBeLessThanOrEqual(1);
        expect(bar.titleRight, at).toBeLessThan(bar.linkLeft);
        expect(bar.linkRight, at).toBeLessThan(bar.barRight);
        expect(bar.titleBottom, at).toBeLessThanOrEqual(bar.barBottom);
        if (width >= 768) expect(bar.clipped, at).toBe(false);
      }
    }
  }
});

test('each demo window uses canonical avatars and marks only relayed senders', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const { app, messages } of exchangeScenes) {
    const window = page.locator(`[data-exchange-window="${app}"]`);
    const rows = window.locator('.swb-win-message:visible');
    await expect(rows).toHaveCount(messages.length);
    for (const [index, [speaker]] of messages.entries()) {
      const message = rows.nth(index);
      const avatar = message.locator('.swb-win-avatar');
      const name = message.locator('p').first();
      if (speaker === 'you') {
        await expect(name).toHaveText('You');
        await expect(avatar.locator('svg')).toHaveClass(/lucide-user-round/);
      }
      const badge = name.locator('.swb-win-bot');
      if (speaker !== 'you' && speaker !== app) {
        await expect(badge).toHaveAttribute('src', '/avatars/swb.png');
        await expect(badge).toHaveCSS('width', '14px');
      } else {
        await expect(badge).toHaveCount(0);
      }
    }
    const frames = await window.locator('.swb-win-message .swb-win-avatar').evaluateAll((avatars) => avatars.map((avatar) => {
      const style = getComputedStyle(avatar);
      return [style.width, style.height, style.borderRadius, style.borderTopWidth];
    }));
    expect(frames.every((frame) => JSON.stringify(frame) === JSON.stringify(frames[0]))).toBe(true);
  }
});

test('reduced motion shows every final transcript in a fitted row', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const demo = page.locator('.swb-exchange');
  const messages = demo.locator('.swb-win-message:visible');
  const total = exchangeScenes.reduce((sum, scene) => sum + scene.messages.length, 0);
  await expect(messages).toHaveCount(total);
  await expect(messages.first()).toHaveCSS('animation-name', 'none');
  const frame = await messages.allTextContents();
  await page.waitForTimeout(1500);
  expect(await messages.allTextContents()).toEqual(frame);

  for (const [path, lang] of [['/', 'en'], ['/zh-Hans', 'zh-Hans'], ['/zh-Hant', 'zh-Hant']] as const) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 899, 900, 1024, 1279, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const frames = await demo.locator('.swb-win-final').evaluateAll((bodies) => bodies.map((node) => {
        const { top, bottom, height } = node.getBoundingClientRect();
        const messages = [...node.querySelectorAll('.swb-win-message')];
        const entries = messages.map((entry) => entry.getBoundingClientRect());
        return {
          top,
          height,
          fits: entries.length === 4 && entries.every((rect) => rect.height > 0 && rect.top >= top && rect.bottom <= bottom),
          topGap: entries[0]?.top - top,
          lines: messages.map((message) => {
            const text = message.querySelector('p:last-child')!;
            return text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight);
          }),
        };
      }));
      const rowHeights = new Map<number, number>();
      for (const [index, { top, height, fits, topGap, lines }] of frames.entries()) {
        const label = `${lang} ${width}px ${exchangeScenes[index].app}`;
        expect(fits, `${label} complete transcript`).toBe(true);
        expect(topGap, `${label} top gap`).toBe(10);
        if (width === 1440) expect(Math.max(...lines), `${label} lines per message`).toBeLessThanOrEqual(2);
        if (rowHeights.has(top)) expect(height, `${label} row height`).toBe(rowHeights.get(top));
        rowHeights.set(top, height);
      }
    }
    const accessible = await demo.ariaSnapshot();
    for (const scene of exchangeScenes) expect(accessible).toContain(scene.messages.at(-1)![1][lang]);
  }
});
