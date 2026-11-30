import { expect, test } from '@playwright/test';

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
      const text = [...node.childNodes].find((child) => child.nodeType === 3 && child.textContent!.trim())!;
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
