import { expect, test, type Page } from '@playwright/test';

const rows = (page: Page, root: string) => page.locator(`${root} [data-radix-scroll-area-viewport] a`).evaluateAll((links) => links.map((link) => {
  const { left, top, height } = link.getBoundingClientRect();
  return { text: link.textContent, left, top, height, active: link.getAttribute('data-active') === 'true', background: getComputedStyle(link).backgroundColor };
}));

const lastReachable = (page: Page, root: string) => page.locator(`${root} [data-radix-scroll-area-viewport]`).evaluate((viewport) => {
  viewport.scrollTop = viewport.scrollHeight;
  const links = viewport.querySelectorAll('a');
  return viewport.getBoundingClientRect().bottom - links[links.length - 1].getBoundingClientRect().bottom;
});

const peek = async (page: Page, y: number) => {
  await page.locator('button[data-collapsed]:visible').first().click();
  await expect(page.locator('#nd-sidebar[data-collapsed="true"]')).toBeHidden();
  await page.waitForTimeout(300);
  const zone = (await page.locator('[data-sidebar-placeholder]').boundingBox())!;
  await page.mouse.move(zone.x + 4, y);
  await page.mouse.move(zone.x + 8, y + 2);
  const aside = page.locator('#nd-sidebar[data-hovered="true"]');
  await expect(aside).toBeVisible();
  await page.waitForTimeout(400);
  return aside;
};

for (const path of ['/docs/get-started', '/ja/docs/install']) {
  for (const width of [1440, 1024]) {
    test(`the collapsed sidebar peek matches the expanded sidebar on ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const expanded = await rows(page, '#nd-sidebar');
      const aside = await peek(page, 450);
      const sheet = await aside.evaluate((node) => {
        const style = getComputedStyle(node);
        const before = getComputedStyle(node, '::before');
        return {
          box: node.getBoundingClientRect().toJSON(),
          header: document.querySelector('#nd-nav')!.getBoundingClientRect().bottom,
          radius: style.borderTopRightRadius,
          shadow: style.boxShadow,
          background: style.backgroundColor,
          page: getComputedStyle(document.body).backgroundColor,
          cover: before.backgroundColor,
          scrim: getComputedStyle(node, '::after').backgroundColor,
          scrimEvents: getComputedStyle(node, '::after').pointerEvents,
          coverWidth: parseFloat(before.width),
        };
      });
      expect(sheet.box.top).toBe(sheet.header);
      expect(sheet.box.bottom).toBe(900);
      expect(sheet.radius).toBe('0px');
      expect(sheet.shadow).toMatch(/ 1px 0px 0px 0px$/);
      expect(sheet.background).toBe(sheet.page);
      expect(sheet.cover).toBe(sheet.page);
      expect(sheet.coverWidth).toBeGreaterThanOrEqual(sheet.box.left);
      expect(sheet.scrim).not.toBe(sheet.page);
      expect(sheet.scrim).not.toBe('rgba(0, 0, 0, 0)');
      expect(sheet.scrimEvents).toBe('none');
      const peeked = await rows(page, '#nd-sidebar');
      expect(peeked.map(({ left, top, height }) => [left, top, height])).toEqual(expanded.map(({ left, top, height }) => [left, top, height]));
      for (const row of expanded.filter((row) => row.active)) expect(row.background).toBe('rgba(0, 0, 0, 0)');
    });
  }
}

test('the collapsed sidebar peek scrolls to its last item', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto('/docs/get-started');
  await peek(page, 300);
  expect(await lastReachable(page, '#nd-sidebar')).toBeGreaterThanOrEqual(24);
});

for (const path of ['/docs/get-started', '/ja/docs/install', '/zh-Hans/docs/get-started', '/zh-Hant/docs/get-started', '/es/docs/get-started', '/fr/docs/get-started', '/de/docs/get-started', '/ko/docs/get-started']) {
  test(`the phone drawer is a full sheet under the header on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('button[aria-controls="nd-sidebar-mobile"]:visible').first().click();
    const drawer = page.locator('#nd-sidebar-mobile');
    await expect(drawer).toBeVisible();
    await page.waitForTimeout(500);
    const sheet = await drawer.evaluate((node) => ({
      box: node.getBoundingClientRect().toJSON(),
      header: document.querySelector('#nd-nav')!.getBoundingClientRect().bottom,
      brand: document.querySelector('[data-header-item="brand"]')!.getBoundingClientRect().left,
      background: getComputedStyle(node).backgroundColor,
      page: getComputedStyle(document.body).backgroundColor,
    }));
    expect(sheet.box.top).toBe(sheet.header);
    expect(sheet.box.left).toBe(0);
    expect(sheet.box.width).toBe(390);
    expect(sheet.box.bottom).toBe(844);
    expect(sheet.background).toBe(sheet.page);
    const links = await rows(page, '#nd-sidebar-mobile');
    expect(links[0].top - sheet.box.top).toBe(24);
    await expect(drawer.getByRole('button').filter({ has: page.locator('svg.lucide-x') })).toHaveCount(0);
    const menu = page.locator('#nd-nav [data-header-item="menu"]');
    await expect(menu.locator('svg.lucide-x')).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(Math.min(...links.map((row) => row.left))).toBe(sheet.brand);
    for (const row of links) expect(row.height).toBe(36);
    for (const row of links.filter((row) => row.active)) expect(row.background).toBe('rgba(0, 0, 0, 0)');
    await menu.click();
    await expect(drawer).toBeHidden();
    await expect(menu.locator('svg.lucide-menu')).toBeVisible();
  });
}

test('the phone drawer scrolls to its last item', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto('/docs/get-started');
  await page.locator('button[aria-controls="nd-sidebar-mobile"]:visible').first().click();
  await expect(page.locator('#nd-sidebar-mobile')).toBeVisible();
  expect(await lastReachable(page, '#nd-sidebar-mobile')).toBeGreaterThanOrEqual(24);
});
