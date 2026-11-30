import { expect, test, type Page } from '@playwright/test';
import { localize, type Locale } from '../../lib/i18n';

async function openSidebar(page: Page) {
  const mobile = page.viewportSize()!.width < 768;
  if (mobile) await page.locator('[data-docs-actions] button[aria-controls="nd-sidebar-mobile"]').click();
  return page.locator(mobile ? '#nd-sidebar-mobile' : '#nd-sidebar');
}

test('groups the docs in the desktop sidebar and mobile drawer', async ({ page }) => {
  await page.goto('/docs/deploy');
  const sidebar = await openSidebar(page);
  const items = sidebar.locator('[data-radix-scroll-area-viewport]').locator('p, hr, a, button');
  const navigation = items.filter({ visible: true });
  await expect(navigation).toHaveText([
    'Get started', 'Install', 'First run', 'Connect',
    'Apps',
    'Assistants', 'Claude Projects', 'Claude', 'ChatGPT', 'ChatGPT dots', 'Muse', 'Grok', 'Grok Bot', 'OpenClaw',
    'Terminal agents', 'Claude Code', 'Codex', 'Antigravity CLI', 'Amp', 'Factory', 'MCP client',
    'Agent workspaces', 'Capy Captains', 'Orca', 'Conductor', 'Paseo', 'Herdr', 'Rex',
    'Paradev', 'Happy', 'Orchestrator', 'Devin', 'Tembo', 'Hoplite', 'Agent of Empires', 'bb', 'boxes.dev', 'Claude Squad',
    'cmux', 'Emdash', 'Maestro', 'MonoCode', 'Multica', 'OpenChamber', 'Traycer',
    'Chat platforms', 'Slack', 'Discord', 'Telegram', 'Feishu / Lark', 'Matrix', 'WeChat ClawBot', 'iMessage',
    'Events', 'GitHub', 'Webhooks', 'Connect another app',
    'Concepts', 'How it works', 'Channel modes', 'Chat answers and routing', 'Security', 'Memory', 'Companion', 'Local sessions', 'SwB',
    'Deploy', 'Deploy', 'Self-hosting', 'Cloudflare',
    'Reference', 'Tools', 'Config', 'Credentials', 'Owner sign-in', 'Operate SwB', 'Updating', 'SwB 1.1 release notes',
    '', 'FAQ', 'About',
  ]);
  await expect(sidebar.getByRole('link', { name: 'Deploy', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('link', { name: 'Updating', exact: true })).toHaveAttribute('href', '/docs/updating');
  await expect(sidebar.getByRole('link', { name: 'Cloudflare', exact: true })).toHaveAttribute('href', '/docs/cloudflare');
  await expect(sidebar.getByRole('link', { name: 'Operate SwB', exact: true })).toHaveAttribute('href', '/docs/operate');
  await expect(sidebar.getByRole('link', { name: 'Chat answers and routing', exact: true })).toHaveAttribute('href', '/docs/chat-answers');
  await expect(sidebar.getByRole('button', { name: 'Blocks', exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Local sessions', exact: true })).toHaveAttribute('href', '/docs/local-sessions');
  await expect(sidebar.getByRole('link', { name: 'Muse', exact: true })).toHaveAttribute('href', '/docs/setup/muse');
  await expect(sidebar.locator('a[href="/docs/setup/lark"]')).toHaveText('Feishu / Lark');
  await expect(sidebar.locator('a[href="/docs/setup/wechat"]')).toHaveText('WeChat ClawBot');
  await expect(sidebar.locator('a[href="/docs/setup/imessage"]')).toHaveText('iMessage');
});

test('the 1.1 snapshot still localizes the Blocks overview label only in its sidebar', async ({ page }) => {
  const labels = [
    ['en', 'Overview'], ['zh-Hans', '概览'], ['zh-Hant', '總覽'], ['es', 'Vista general'],
    ['fr', 'Vue d’ensemble'], ['de', 'Übersicht'], ['ko', '개요'], ['ja', '概要'],
  ] as const satisfies ReadonlyArray<readonly [Locale, string]>;
  for (const [lang, label] of labels) {
    const path = localize(lang, '/docs/v1.1/blocks');
    await page.goto(path);
    const heading = page.locator('#nd-page h1');
    const sidebar = await openSidebar(page);
    const overview = sidebar.getByRole('link', { name: label, exact: true });
    await expect(overview).toHaveAttribute('href', path);
    await expect(overview).toHaveAttribute('aria-current', 'page');
    await expect(heading).not.toHaveText(label);
    if (lang === 'en') await expect(heading).toHaveText('Blocks');
  }
});
