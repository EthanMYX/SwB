import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

test('the Open in buttons carry the Claude and ChatGPT marks beside the copy icon', async ({ page }) => {
  await page.goto('/docs/setup/claude');
  const row = page.locator('[data-prompt-actions]').first();
  await expect(row.locator('.lucide-external-link')).toHaveCount(0);
  const copy = row.getByRole('button', { name: 'Copy prompt', exact: true });
  const copyIcon = (await copy.locator('svg').boundingBox())!;
  const copyButton = (await copy.boundingBox())!;
  expect(Math.abs(copyIcon.y + copyIcon.height / 2 - (copyButton.y + copyButton.height / 2))).toBeLessThanOrEqual(1);
  for (const [app, avatar] of [['Claude', '/avatars/claude.png'], ['ChatGPT', '/avatars/chatgpt.png']]) {
    const link = row.getByRole('link', { name: `Open in ${app}`, exact: true });
    const mark = link.locator('.swb-mark-tile');
    await expect(mark.locator('img')).toHaveAttribute('src', avatar);
    const box = (await mark.boundingBox())!;
    expect(Math.round(box.width)).toBe(18);
    expect(Math.round(box.height)).toBe(18);
    expect(await mark.evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).not.toBe('0px');
    const button = (await link.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - (button.y + button.height / 2))).toBeLessThanOrEqual(1);
    expect(button.height).toBe(copyButton.height);
    const gap = await link.evaluate((node) => {
      const text = [...node.querySelectorAll(':scope > span:not(.swb-mark-tile)')].find((child) => getComputedStyle(child).display !== 'none')!;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect().left - node.querySelector('.swb-mark-tile')!.getBoundingClientRect().right;
    });
    expect(Math.round(gap)).toBe(8);
  }
});

test('the Open in menu lists Claude and ChatGPT with their round marks', async ({ page }) => {
  await page.goto('/docs/install');
  await page.getByRole('button', { name: 'Open in', exact: true }).click();
  const menu = page.locator('[data-radix-popper-content-wrapper]');
  for (const [app, avatar] of [['ChatGPT', 'chatgpt-96.webp'], ['Claude', 'claude.png']]) {
    const link = menu.getByRole('link', { name: new RegExp(`Open in ${app}`) });
    await expect(link).toBeVisible();
    const style = await link.evaluate((node) => {
      const before = getComputedStyle(node, '::before');
      return { image: before.backgroundImage, width: before.width, radius: before.borderTopLeftRadius, svg: getComputedStyle(node.querySelector('svg')!).display };
    });
    expect(style.image).toContain(avatar);
    expect(style.width).toBe('16px');
    expect(style.radius).not.toBe('0px');
    expect(style.svg).toBe('none');
  }
});

for (const width of [320, 390]) {
  test(`the prompt actions share one even row at ${width}px in every locale`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const locale of locales) {
      for (const path of ['/docs/setup/claude', '/docs/v1.1/get-started?agents=claude']) {
        await page.goto(localize(locale, path));
        const row = page.locator('[data-prompt-actions]').first();
        await expect(row).toBeVisible();
        const actions = row.locator('button, a');
        const count = path.includes('get-started') ? 2 : 3;
        await expect(actions).toHaveCount(count);
        const boxes = await actions.evaluateAll((nodes) => nodes.map((node) => {
          const box = node.getBoundingClientRect();
          const text = (node as HTMLElement).innerText.trim();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, text, label: node.getAttribute('aria-label'), title: node.getAttribute('title'), clipped: node.scrollWidth > node.clientWidth };
        }));
        const where = `${locale} ${path} ${width}px`;
        expect(new Set(boxes.map((box) => Math.round(box.top))).size, where).toBe(1);
        expect(boxes.map((box) => box.text).slice(1), where).toEqual(['Claude', 'ChatGPT'].slice(0, count - 1));
        expect(boxes.every((box) => !box.clipped), where).toBe(true);
        const rowBox = (await row.boundingBox())!;
        expect(boxes[0].left, where).toBeGreaterThanOrEqual(rowBox.x);
        expect(boxes[count - 1].right, where).toBeLessThanOrEqual(rowBox.x + rowBox.width);
        const gaps = boxes.slice(1).map((box, index) => box.left - boxes[index].right);
        expect(Math.max(...gaps) - Math.min(...gaps), where).toBeLessThanOrEqual(1);
        expect(Math.max(...boxes.map((box) => box.width)) - Math.min(...boxes.map((box) => box.width)), where).toBeLessThanOrEqual(1);
        expect(await row.evaluate((node) => node.scrollWidth <= node.clientWidth), where).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), where).toBe(true);
        for (const box of boxes) {
          expect(box.label, where).toBeTruthy();
          expect(box.title, where).toBe(box.label);
        }
        expect(boxes[1].label, where).toContain('Claude');
        if (count === 3) expect(boxes[2].label, where).toContain('ChatGPT');
        expect(boxes[0].label!.length, where).toBeGreaterThan(boxes[0].text.length);
      }
    }
  });
}

test('the full action names return above 480px', async ({ page }) => {
  await page.setViewportSize({ width: 481, height: 800 });
  await page.goto('/docs/setup/claude');
  const row = page.locator('[data-prompt-actions]').first();
  await expect(row.getByRole('button', { name: 'Copy prompt' })).toHaveText('Copy prompt', { useInnerText: true });
  await expect(row.getByRole('link', { name: 'Open in Claude' })).toHaveText('Open in Claude', { useInnerText: true });
  await expect(row.getByRole('link', { name: 'Open in ChatGPT' })).toHaveText('Open in ChatGPT', { useInnerText: true });
});
