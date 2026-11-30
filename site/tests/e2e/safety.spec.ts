import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { locales, localize } from '../../lib/i18n';

const title = (locale: string, slug: string) =>
  readFileSync(join(process.cwd(), '..', 'docs', locale, `${slug}.mdx`), 'utf8').match(/^title: (.+)$/m)![1];

async function openSidebar(page: Page) {
  const mobile = page.viewportSize()!.width < 768;
  if (mobile) await page.locator('[data-docs-actions] button[aria-controls="nd-sidebar-mobile"]').click();
  return page.locator(mobile ? '#nd-sidebar-mobile' : '#nd-sidebar');
}

test('the safety page renders in every locale, sits after Security in the sidebar and links SECURITY.md', async ({ page }) => {
  for (const locale of locales) {
    const path = localize(locale, '/docs/safety');
    const response = await page.goto(path);
    expect(response?.status(), locale).toBe(200);
    await expect(page.locator('h1'), locale).toHaveText(title(locale, 'safety'));
    await expect(page.locator('article h2'), locale).toHaveCount(5);
    await expect(page.locator('article p a[href$="/blob/release/1.0/SECURITY.md"]'), locale).toHaveCount(1);
    await expect(page.locator('article p a[href$="/docs/security"]'), locale).toHaveCount(1);
    await expect(page.locator('article p a[href$="/docs/report-an-issue"]'), locale).toHaveCount(1);

    const sidebar = await openSidebar(page);
    const link = sidebar.getByRole('link', { name: title(locale, 'safety'), exact: true });
    await expect(link, locale).toHaveAttribute('href', path);
    await expect(link, locale).toHaveAttribute('aria-current', 'page');
    const names = await sidebar.locator('[data-radix-scroll-area-viewport]').locator('a').filter({ visible: true }).allTextContents();
    expect(names[names.indexOf(title(locale, 'safety')) - 1], locale).toBe(title(locale, 'security'));
  }
});

test('the footer Security link and the safety page point at the same SECURITY.md', async ({ page }) => {
  await page.goto('/docs/safety');
  const href = await page.locator('article p a[href$="/SECURITY.md"]').getAttribute('href');
  await expect(page.locator('footer a[href$="/SECURITY.md"]')).toHaveAttribute('href', href!);
});
