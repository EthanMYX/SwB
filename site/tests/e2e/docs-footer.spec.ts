import { expect, test } from '@playwright/test';

for (const [path, cardCount, edge] of [
  ['/docs/get-started', 1, 'next'], ['/docs/install', 2, 'both'], ['/docs/about', 1, 'previous'],
] as const) {
  test(`${path} pagination fits above the shared footer at the end of document scroll`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator('#nd-sidebar')).toHaveCount(page.viewportSize()!.width < 768 ? 0 : 1);
    await page.evaluate(() => document.fonts.ready);
    const navigation = page.locator('[data-docs-page-navigation]');
    const footer = page.locator('[data-site-footer]');
    const cards = navigation.locator('[data-docs-pagination] > a');
    await expect(footer).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Toggle Theme' })).toHaveCount(1);
    await expect(cards).toHaveCount(cardCount);
    await expect(navigation).toHaveCSS('border-top-width', '1px');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => footer.evaluate((node) => Math.max(
      Math.abs(document.documentElement.scrollHeight - window.innerHeight - window.scrollY),
      Math.abs(window.innerHeight - node.getBoundingClientRect().bottom),
    ))).toBeLessThanOrEqual(1);
    const foot = (await footer.boundingBox())!;
    const nav = (await navigation.boundingBox())!;
    const body = (await page.locator('#nd-page .swb-mdx').boundingBox())!;
    const theme = (await footer.getByRole('button', { name: 'Toggle Theme' }).boundingBox())!;
    const measured = await Promise.all((await cards.all()).map((card) => card.boundingBox()));
    expect(nav.y - (body.y + body.height)).toBeGreaterThanOrEqual(32);
    expect(Math.abs(nav.x + nav.width - (body.x + body.width))).toBeLessThanOrEqual(1);
    expect(foot.y - (nav.y + nav.height)).toBeGreaterThanOrEqual(24);
    for (const [index, card] of measured.entries()) {
      expect(Math.abs(card!.width - (nav.width - 12) / 2)).toBeLessThanOrEqual(1);
      const target = index === 1 || edge === 'next' ? nav.x + nav.width - card!.width : nav.x;
      expect(Math.abs(card!.x - target)).toBeLessThanOrEqual(1);
      expect(card!.y - nav.y).toBeGreaterThanOrEqual(24);
      expect(theme.y - (card!.y + card!.height)).toBeGreaterThanOrEqual(16);
    }
    if (cardCount === 2) expect(measured[0]!.y).toBe(measured[1]!.y);
  });
}

test('a short docs page accounts for the header in its minimum height', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 3200 });
  await page.goto('/docs/report-an-issue');
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(3200);
  await expect(page.locator('[data-site-footer] [data-theme-toggle]')).toBeInViewport();
});

test('the sidebar scrolls independently to its last link at the end of a docs page', async ({ page }) => {
  const { width } = page.viewportSize()!;
  const mobile = width < 768;
  await page.setViewportSize({ width, height: 600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/docs/setup/claude');
  await expect(page.locator('#nd-sidebar')).toHaveCount(mobile ? 0 : 1);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const footer = page.locator('[data-site-footer]');
  await expect(footer.locator('[data-theme-toggle]')).toBeInViewport();
  await footer.evaluate((node) => scrollTo(0, node.getBoundingClientRect().top + scrollY - innerHeight));
  if (mobile) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Open Sidebar', exact: true }).click();
  }
  const sidebar = page.locator(mobile ? '#nd-sidebar-mobile' : '#nd-sidebar');
  const viewport = sidebar.locator('[data-radix-scroll-area-viewport]');
  await expect(sidebar.getByRole('link', { name: 'Connect another app', exact: true })).toBeVisible();
  const last = viewport.getByRole('link').last();
  await expect(last).toHaveText('About');
  await viewport.evaluate((node) => Promise.allSettled(node.getAnimations({ subtree: true }).map(({ finished }) => finished)));
  await expect.poll(() => viewport.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
  const documentScroll = await page.evaluate(() => window.scrollY);
  await viewport.hover();
  await page.mouse.wheel(0, 3000);
  await expect(last).toBeInViewport({ ratio: 1 });
  await last.click({ trial: true });
  expect(await page.evaluate(() => window.scrollY)).toBe(documentScroll);
  if (!mobile) {
    const bounds = (await viewport.boundingBox())!;
    expect(Math.abs(bounds.y - 56)).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.y + bounds.height - 600)).toBeLessThanOrEqual(1);
  }
});

test('home, About and docs share the same footer link groups and bottom line', async ({ page }) => {
  const repo = 'https://github.com/ZhehanZhang/SwB', file = (name: string) => repo + '/blob/main/' + name;
  const links = ['/docs/get-started', '/docs/connect', '/docs/deploy', '/docs/faq', repo, repo + '/releases', file('CHANGELOG.md'), repo + '/issues/new?template=bug_report.yml', file('CONTRIBUTING.md'), file('SECURITY.md'), '/about', 'https://x.com/zhehanz', 'mailto:hello@swb.one', file('LICENSE')];
  for (const path of ['/', '/about', '/docs/get-started', '/docs/setup/claude', '/docs/deploy']) {
    await page.goto(path);
    const footer = page.locator('[data-site-footer]');
    await expect(footer).toHaveCount(1);
    await expect(footer).toHaveCSS('border-top-width', '0px');
    await expect(footer.locator('[data-footer-group]')).toHaveCount(3);
    await expect(footer.getByRole('button', { name: 'Toggle Theme' })).toHaveCount(1);
    await expect(footer.getByRole('button', { name: 'Language' })).toHaveCount(0);
    await expect(footer.getByRole('button', { name: /^Docs version/ })).toHaveCount(0);
    await expect(footer.locator('[data-footer-bar]')).toContainText('© 2026 SwB contributors');
    expect(await footer.locator('a').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(links);
  }
});
