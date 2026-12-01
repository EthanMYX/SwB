import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

const origin = 'https://swb.acme.nz';

for (const lang of locales) {
  test(lang + ' the address chip hugs the stored address and keeps its punctuation attached', async ({ page }) => {
    await page.addInitScript((address) => localStorage.setItem('swb-address', address), origin);
    await page.goto(localize(lang, '/docs/setup/chatgpt'));
    const chips = page.locator('.swb-mdx p code .swb-inline-address');
    await expect(chips.first()).toContainText(origin);
    const boxes = await chips.evaluateAll((nodes) => nodes.map((chip) => {
      const code = chip.closest('code')!;
      const style = getComputedStyle(code);
      const edges = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, key) => sum + parseFloat(style[key as 'paddingLeft']), 0);
      const lines = Array.from(code.getClientRects());
      const after = code.nextSibling;
      let gap = 0;
      if (after?.nodeType === Node.TEXT_NODE && /^[.。]/.test(after.textContent!)) {
        const mark = document.createRange();
        mark.setStart(after, 0);
        mark.setEnd(after, 1);
        const box = mark.getBoundingClientRect();
        const last = code.getClientRects()[code.getClientRects().length - 1];
        gap = Math.abs(box.top - last.top) > 4 ? 999 : box.left - last.right;
      }
      return {
        text: chip.textContent,
        width: lines.reduce((sum, box) => sum + box.width, 0) - edges * (style.boxDecorationBreak === 'clone' ? lines.length : 1),
        textWidth: Array.from(chip.querySelectorAll('.swb-address-part')).reduce((sum, part) => sum + part.getBoundingClientRect().width, 0),
        gap,
      };
    }));
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box.text).toMatch(/^https:\/\/swb\.acme\.nz(?:\/[\w./-]*)?$/);
      expect(Math.abs(box.width - box.textWidth)).toBeLessThanOrEqual(1);
      expect(box.gap).toBeLessThanOrEqual(1);
    }
  });
}

test('the address chip breaks only after a slash or a dot in the host and path', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => localStorage.setItem('swb-address', 'https://swb-a-very-long-team-name.example.net'));
  await page.goto('/docs/setup/chatgpt');
  const chip = page.locator('.swb-mdx p code .swb-inline-address').first();
  await expect(chip).toContainText('https://swb-a-very-long-team-name.example.net/mcp');
  const lines = await chip.evaluate((node) => {
    const text = node.textContent!;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const tops: { char: string; top: number }[] = [];
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
      for (let index = 0; index < current.textContent!.length; index++) {
        const range = document.createRange();
        range.setStart(current, index);
        range.setEnd(current, index + 1);
        tops.push({ char: current.textContent![index], top: Math.round(range.getBoundingClientRect().top) });
      }
    }
    const breaks = tops.flatMap((item, index) => index && item.top !== tops[index - 1].top ? [tops[index - 1].char] : []);
    return { text, breaks, scheme: new Set(tops.slice(0, 8).map(({ top }) => top)).size };
  });
  expect(lines.scheme).toBe(1);
  for (const char of lines.breaks) expect(['.', '/']).toContain(char);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
