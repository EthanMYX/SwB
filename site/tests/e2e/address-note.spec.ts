import { expect, test } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

const origin = 'https://my-swb.example.com';
const setLabels = {
  en: 'Set your address',
  'zh-Hans': '设置你的地址',
  'zh-Hant': '設定你的網址',
  es: 'Define tu dirección',
  fr: 'Définir votre adresse',
  de: 'Adresse festlegen',
  ko: '내 주소 설정',
  ja: 'アドレスを設定',
};

for (const lang of locales) {
  test(lang + ' shows the address notice on an address page and the link opens the address dialog', async ({ page }) => {
    await page.goto(localize(lang, '/docs/setup/claude-code'));
    const note = page.locator('[data-address-note]');
    await expect(note).toHaveCount(1);
    await expect(note).toBeVisible();
    await note.getByRole('link', { name: setLabels[lang] }).click();
    const field = page.locator('[data-radix-popper-content-wrapper] input');
    await expect(field).toBeVisible();
    await field.fill(origin);
    await field.press('Enter');
    await expect(note).toHaveCount(0);
    await expect(page.locator('.swb-mdx')).toContainText(origin);
    await expect(page.locator('.swb-mdx [data-swb-fill]')).toHaveCount(0);
  });

  test(lang + ' hides the address notice on pages without address links', async ({ page }) => {
    for (const path of ['/docs/faq', '/docs/about', '/docs/safety']) {
      await page.goto(localize(lang, path));
      await expect(page.locator('[data-docs-actions]')).toBeVisible();
      await expect(page.locator('[data-address-note]')).toHaveCount(0);
    }
  });

  test(lang + ' never shows the address notice when an address is stored', async ({ page }) => {
    await page.addInitScript((address) => {
      localStorage.setItem('swb-address', address);
      new MutationObserver(() => {
        if (document.querySelector<HTMLElement>('[data-address-note]')?.checkVisibility()) (window as unknown as { swbNoteSeen: boolean }).swbNoteSeen = true;
      }).observe(document, { childList: true, subtree: true });
    }, origin);
    await page.goto(localize(lang, '/docs/setup/claude-code'));
    await expect(page.locator('.swb-mdx')).toContainText(origin);
    await expect(page.locator('[data-address-note]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { swbNoteSeen?: boolean }).swbNoteSeen ?? false)).toBe(false);
  });
}

test('the address notice sits under the translation notice', async ({ page }) => {
  await page.goto('/ja/docs/setup/claude-code');
  const translation = page.locator('[data-translation-note]');
  const note = page.locator('[data-address-note]');
  await expect(note).toBeVisible();
  const [above, below] = [await translation.boundingBox(), await note.boundingBox()];
  expect(below!.y).toBeGreaterThan(above!.y + above!.height);
});

test('Get started shows the address notice and its link opens the stage one address dialog', async ({ page }) => {
  await page.goto('/docs/get-started');
  const note = page.locator('[data-address-note]');
  await expect(note).toBeVisible();
  await note.getByRole('link').click();
  await expect(page.locator('[data-set-address="inline"]')).toHaveAttribute('data-state', 'open');
  const field = page.locator('[data-radix-popper-content-wrapper] input');
  await expect(field).toBeInViewport();
  await field.fill('https://my-swb.example.com');
  await field.press('Enter');
  await expect(note).toHaveCount(0);
});
