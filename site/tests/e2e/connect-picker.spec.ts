import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const groups = [
  [
    ['Claude Projects', 'claude-project', 'claude.png'],
    ['Claude', 'claude', 'claude.png'],
    ['ChatGPT', 'chatgpt', 'chatgpt.png'],
    ['ChatGPT dots', 'dots', 'dots.png'],
    ['Muse', 'muse', 'muse.png'],
    ['Grok', 'grok', 'grok.png'],
    ['Grok Bot', 'grok-bot', 'grok-bot.png'],
    ['OpenClaw', 'openclaw', 'openclaw.png'],
  ],
  [
    ['Claude Code', 'claude-code', 'claude-code.png'],
    ['Codex', 'codex', 'codex.png'],
    ['Antigravity CLI', 'antigravity-cli', 'antigravity.png'],
    ['Amp', 'amp', 'amp.png'],
    ['Factory', 'factory', 'public/avatars/factory.png'],
    ['MCP client', 'mcp-client', '.lucide-terminal'],
  ],
  [
    ['Capy Captains', 'capy-captain', 'capy.png'],
    ['Orca', 'orca', 'orca.png'],
    ['Conductor', 'conductor', 'public/avatars/conductor.png'],
    ['Paseo', 'paseo', 'paseo.png'],
    ['Herdr', 'herdr', 'public/avatars/herdr.png'],
    ['Rex', 'rex', 'public/avatars/rex.png'],
    ['Paradev', 'paradev', 'public/avatars/paradev.png'],
    ['Happy', 'happy', 'public/avatars/happy.png'],
    ['Orchestrator', 'orchestrator', 'public/avatars/orchestrator.png'],
    ['Devin', 'devin', 'public/avatars/devin.png'],
    ['Tembo', 'tembo', 'public/avatars/tembo.png'],
    ['Hoplite', 'hoplite', 'public/avatars/hoplite.png'],
    ['Agent of Empires', 'agent-of-empires', 'public/avatars/agent-of-empires.png'],
    ['bb', 'bb', 'public/avatars/bb.png'],
    ['boxes.dev', 'boxes', 'public/avatars/boxes.png'],
    ['Claude Squad', 'claude-squad', 'public/avatars/claude-squad.png'],
    ['cmux', 'cmux', 'public/avatars/cmux.png'],
    ['Emdash', 'emdash', 'public/avatars/emdash.png'],
    ['Maestro', 'maestro', 'public/avatars/maestro.png'],
    ['MonoCode', 'monocode', 'public/avatars/monocode.png'],
    ['Multica', 'multica', 'public/avatars/multica.png'],
    ['OpenChamber', 'openchamber', 'public/avatars/openchamber.png'],
    ['Traycer', 'traycer', 'public/avatars/traycer.png'],
  ],
  [
    ['Slack', 'slack', 'marks/slack.svg'],
    ['Discord', 'discord', 'marks/discord.svg'],
    ['Telegram', 'telegram', 'marks/telegram.svg'],
    ['Feishu / Lark', 'lark', 'assets/lark.svg'],
    ['Matrix', 'matrix', 'public/marks/matrix.svg'],
    ['WeChat ClawBot', 'wechat', 'assets/wechat.svg'],
    ['iMessage', 'imessage', 'public/marks/imessage.svg'],
  ],
  [
    ['GitHub', 'github', 'marks/github.svg'],
    ['Webhooks', 'webhooks', '.lucide-webhook'],
  ],
] as const;

const locales = {
  en: {
    definition: 'An agent is an AI that can read and send SwB messages.',
    groups: ['Assistants', 'Terminal agents', 'Agent workspaces', 'Chat platforms', 'Events'],
    another: 'Connect another app',
    more: 'More',
    anchors: ['agent-guidance', 'connect-with-a-pairing-code', 'inbox-event-stream'],
  },
  de: {
    definition: 'Ein Agent ist eine KI, die SwB-Nachrichten lesen und senden kann.',
    groups: ['Assistenten', 'Terminal-Agenten', 'Agenten-Arbeitsbereiche', 'Chatplattformen', 'Ereignisse'],
    another: 'Weitere App verbinden',
    more: 'Mehr',
    anchors: ['anleitung-für-agenten', 'mit-einem-kopplungscode-verbinden', 'ereignisstrom-des-posteingangs'],
  },
  es: {
    definition: 'Un agente es una IA que puede leer y enviar mensajes de SwB.',
    groups: ['Asistentes', 'Agentes de terminal', 'Espacios de trabajo de agentes', 'Plataformas de chat', 'Eventos'],
    another: 'Conectar otra app',
    more: 'Más',
    anchors: ['instrucciones-para-el-agente', 'conectar-con-un-código-de-emparejamiento', 'flujo-de-eventos-de-la-bandeja-de-entrada'],
  },
  fr: {
    definition: 'Un agent est une IA qui peut lire et envoyer des messages SwB.',
    groups: ['Assistants', 'Agents de terminal', 'Espaces de travail d’agents', 'Plateformes de messagerie', 'Événements'],
    another: 'Connecter une autre application',
    more: 'Plus',
    anchors: ['instructions-pour-les-agents', 'connecter-un-agent-avec-un-code-dappairage', 'flux-des-événements-de-la-boîte-de-réception'],
  },
  ja: {
    definition: 'エージェントは、SwB のメッセージを読み取って送信できる AI です。',
    groups: ['AI アシスタント', 'ターミナルエージェント', 'エージェントワークスペース', 'チャットサービス', 'イベント'],
    another: 'ほかのアプリを接続する',
    more: 'その他',
    anchors: ['エージェント向けの指示', 'ペアリングコードで接続する', 'インボックスのイベントストリーム'],
  },
  ko: {
    definition: '에이전트는 SwB 메시지를 읽고 보낼 수 있는 AI입니다.',
    groups: ['AI 어시스턴트', '터미널 에이전트', '에이전트 워크스페이스', '채팅 플랫폼', '이벤트'],
    another: '다른 앱 연결',
    more: '더 보기',
    anchors: ['에이전트-지침', '페어링-코드로-연결', '받은편지함-이벤트-스트림'],
  },
  'zh-Hans': {
    definition: '智能体是能读取和发送 SwB 消息的 AI。',
    groups: ['AI 助手', '终端智能体', '智能体工作台', '聊天平台', '事件来源'],
    another: '连接其他应用',
    more: '更多',
    anchors: ['智能体指引', '用配对码连接', '收件箱事件流'],
  },
  'zh-Hant': {
    definition: '代理是能讀取和傳送 SwB 訊息的 AI。',
    groups: ['AI 助理', '終端機代理', '代理工作台', '聊天平台', '事件來源'],
    another: '連接其他應用程式',
    more: '更多',
    anchors: ['代理指引', '用配對碼連接', '收件匣事件串流'],
  },
};

for (const [lang, copy] of Object.entries(locales)) {
  test(`${lang} Connect shows direct links to every app and keeps its guide anchors`, async ({ page, request }) => {
    const docs = lang === 'en' ? '/docs' : `/${lang}/docs`;
    expect((await page.goto(`${docs}/connect`))?.status()).toBe(200);
    const article = page.locator('.swb-mdx');
    const picker = article.locator('[data-connect-picker]');
    await expect(picker.getByRole('heading', { level: 2 })).toHaveText(copy.groups);
    await expect(article.getByText(copy.definition, { exact: true })).toBeVisible();
    await expect(picker.getByRole('link')).toHaveCount(51);

    const urls = [];
    for (const [index, entries] of groups.entries()) {
      const group = picker.getByRole('region', { name: copy.groups[index], exact: true });
      await expect(group.getByRole('link')).toHaveText([
        ...entries.map(([name]) => name),
        copy.more,
      ]);
      for (const [name, slug] of entries) {
        const href = `${docs}/setup/${slug}`;
        await expect(group.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
        urls.push(href);
      }
    }

    const anotherHref = `${docs}/setup/connect-another-app`;
    const moreTiles = picker.getByRole('link', { name: copy.another, exact: true });
    await expect(moreTiles).toHaveCount(5);
    await expect(picker.locator('a[data-connect-more]')).toHaveCount(5);
    const tile = await picker.getByRole('link', { name: 'Amp', exact: true }).boundingBox();
    for (const more of await moreTiles.all()) {
      await expect(more).toHaveAttribute('href', anotherHref);
      await expect(more).toHaveText(copy.more);
      await expect(more.locator('.swb-mark-tile .lucide-plus')).toBeVisible();
      const moreBox = await more.boundingBox();
      expect(moreBox!.height).toBe(tile!.height);
      expect(moreBox!.width).toBe(tile!.width);
      await more.focus();
      await expect(more).toBeFocused();
    }
    urls.push(anotherHref);
    for (const anchor of copy.anchors) {
      await expect(article.locator(`h2[id="${anchor}"]`)).toBeVisible();
    }

    await Promise.all(urls.map(async (href) => {
      const response = await request.get(href, { maxRedirects: 0 });
      expect(response.status(), href).toBe(200);
    }));

    expect((await page.goto(`${docs}/get-started`))?.status()).toBe(200);
    await expect(article.getByRole('link').filter({ has: page.locator('h3') })).toHaveCount(3);
    for (const slug of ['install', 'first-run', 'connect']) {
      await expect(article.locator(`a[href="${docs}/${slug}"]`)).toBeVisible();
    }
    await expect(article.locator('[data-get-started], [data-connect-picker]')).toHaveCount(0);
  });
}

test('a shared Connect URL highlights its app aliases and slugs', async ({ page }) => {
  await page.goto('/docs/connect?agents=chatgpt-dots,capy,gemini-cli,claude,unknown');
  const picker = page.locator('[data-connect-picker]');
  await expect(picker.locator('a[data-selected="true"]')).toHaveText(['Claude', 'ChatGPT dots', 'Antigravity CLI', 'Capy Captains']);
  await expect(picker.getByRole('link', { name: 'Antigravity CLI', exact: true })).toHaveAttribute('href', '/docs/setup/antigravity-cli');
  await expect(picker.getByRole('link')).toHaveCount(51);

  await page.goto('/docs/connect');
  await expect(picker.locator('a[data-selected="true"]')).toHaveCount(0);
});

test('Connect marks use the bundled avatars and app glyphs with round clipping', async ({ page, request }) => {
  await page.goto('/docs/connect');
  const picker = page.locator('[data-connect-picker]');
  for (const [name, , asset] of groups.flat()) {
    const link = picker.getByRole('link', { name, exact: true });
    const mark = link.locator('.swb-mark-tile');
    const fits = await link.evaluate((node) => {
      const label = node.lastElementChild!;
      return label.scrollWidth <= label.clientWidth + 1;
    });
    expect(fits, name).toBe(true);
    await expect(mark).toBeVisible();
    const geometry = await mark.evaluate((node) => {
      const { width, height } = node.getBoundingClientRect();
      const { borderTopLeftRadius, overflow } = getComputedStyle(node);
      const radius = borderTopLeftRadius.endsWith('%') ? width * parseFloat(borderTopLeftRadius) / 100 : parseFloat(borderTopLeftRadius);
      return { square: width === height, round: radius >= width / 2, overflow };
    });
    expect(geometry, name).toEqual({ square: true, round: true, overflow: 'hidden' });

    if (asset.startsWith('.')) {
      await expect(mark.locator(asset)).toBeVisible();
      continue;
    }
    const image = await mark.locator('img').count()
      ? (await mark.locator('img').getAttribute('src'))!
      : (await mark.locator('.swb-mark-glyph').evaluate((node) => getComputedStyle(node).maskImage)).slice(5, -2);
    const response = await request.get(image);
    expect(response.status(), name).toBe(200);
    const path = asset.startsWith('public/') ? `site/${asset}`
      : asset.endsWith('.png') ? `src/switchboard/slack/avatars/${asset}`
      : asset.startsWith('marks/') ? `src/switchboard/${asset}` : `web/src/${asset}`;
    expect(await response.body(), name).toEqual(readFileSync(resolve(__dirname, '../../..', path)));
  }
});

test('edge halos mark only the avatars that match the page theme', async ({ page }) => {
  const filterOf = (name: string) => page.locator('[data-connect-picker]').getByRole('link', { name, exact: true })
    .locator('.swb-mark-tile').evaluate((node) => ({ tone: node.getAttribute('data-tone'), filter: getComputedStyle(node).filter }));
  const halo = (color: string) => `drop-shadow(${color} 0px 0px 0.5px) drop-shadow(${color} 0px 0px 0.5px)`;

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/docs/connect');
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await filterOf('Conductor')).toEqual({ tone: 'dark', filter: halo('rgba(255, 255, 255, 0.35)') });
  expect(await filterOf('Muse')).toEqual({ tone: 'light', filter: 'none' });
  expect(await filterOf('Claude')).toEqual({ tone: null, filter: 'none' });

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/docs/connect');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  expect(await filterOf('Conductor')).toEqual({ tone: 'dark', filter: 'none' });
  expect(await filterOf('Muse')).toEqual({ tone: 'light', filter: 'drop-shadow(rgba(0, 0, 0, 0.16) 0px 0px 0.5px)' });
  expect(await filterOf('Claude')).toEqual({ tone: null, filter: 'none' });
});
