import { expect, test } from '@playwright/test';

const founders = [
  ['/about', 'Who started SwB', 'who-makes-swb'],
  ['/de/about', 'Wer SwB gestartet hat', 'wer-swb-entwickelt'],
  ['/es/about', 'Quién inició SwB', 'quién-está-detrás-de-swb'],
  ['/fr/about', 'Qui a lancé SwB', 'qui-développe-swb'],
  ['/ja/about', 'SwB を始めた人', 'swb-の作者'],
  ['/ko/about', 'SwB을 시작한 사람', 'swb을-만드는-사람'],
  ['/zh-Hans/about', 'SwB 的发起人', 'swb-的作者'],
  ['/zh-Hant/about', 'SwB 的發起人', 'swb-的作者'],
] as const;

for (const [path, name, anchor] of founders) {
  test(`${path} identifies the founder and links to his X profile`, async ({ page }) => {
    await page.goto(`${path}#${encodeURIComponent(anchor)}`);
    const heading = page.getByRole('heading', { level: 2 }).filter({
      has: page.getByRole('link', { name, exact: true }),
    });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveAttribute('id', anchor);
    const handle = page.getByRole('link', { name: '@zhehanz', exact: true });
    await expect(handle).toBeVisible();
    await expect(handle).toHaveAttribute('href', 'https://x.com/zhehanz');
  });
}
