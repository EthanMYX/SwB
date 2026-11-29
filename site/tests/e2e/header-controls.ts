import { expect, type Page } from '@playwright/test';

export const compactHeader = (page: Page) => page.viewportSize()!.width < 768;

export async function headerControl(page: Page, item: 'version' | 'language' | 'address' | 'github') {
  if (!compactHeader(page)) return page.locator(`#nd-nav [data-header-item="${item}"]`);
  const sheet = page.locator('[data-header-sheet][data-state="open"]');
  if (!(await sheet.isVisible())) {
    await page.locator('#nd-nav [data-header-item="menu"]').click();
    await expect(sheet).toBeVisible();
  }
  return sheet.locator(`[data-sheet-item="${item}"]`);
}
