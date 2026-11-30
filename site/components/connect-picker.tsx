'use client';

import { Plus, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import capy from '../../src/switchboard/slack/avatars/capy.png';
import { localize, type Locale } from '@/lib/i18n';
import { MarkTile, glyphSize, markTone, type MarkKind } from './mark-tile';
import styles from './app-picker.module.css';

const avatars = {
  capy: capy.src,
  amp: '/avatars/amp.png',
  orca: '/avatars/orca.png',
  paseo: '/avatars/paseo.png',
  rex: '/avatars/rex.png',
  conductor: '/avatars/conductor.png',
  herdr: '/avatars/herdr.png',
  paradev: '/avatars/paradev.png',
  happy: '/avatars/happy.png',
  orchestrator: '/avatars/orchestrator.png',
  devin: '/avatars/devin.png',
  tembo: '/avatars/tembo.png',
  hoplite: '/avatars/hoplite.png',
  'agent-of-empires': '/avatars/agent-of-empires.png',
  bb: '/avatars/bb.png',
  boxes: '/avatars/boxes.png',
  'claude-squad': '/avatars/claude-squad.png',
  cmux: '/avatars/cmux.png',
  emdash: '/avatars/emdash.png',
  maestro: '/avatars/maestro.png',
  monocode: '/avatars/monocode.png',
  multica: '/avatars/multica.png',
  openchamber: '/avatars/openchamber.png',
  traycer: '/avatars/traycer.png',
  factory: '/avatars/factory.png',
};
const glyphs = { mcp: Terminal };

type Mark = MarkKind | keyof typeof avatars | keyof typeof glyphs;
type Entry = readonly [name: string, slug: string, mark: Mark];

const groups = {
  assistants: [
    ['Claude Projects', 'claude-project', 'claude'],
    ['Claude', 'claude', 'claude'],
    ['ChatGPT', 'chatgpt', 'chatgpt'],
    ['ChatGPT dots', 'dots', 'dots'],
    ['Muse', 'muse', 'muse'],
    ['Grok', 'grok', 'grok'],
    ['Grok Bot', 'grok-bot', 'grok-bot'],
    ['OpenClaw', 'openclaw', 'openclaw'],
  ],
  terminal: [
    ['Claude Code', 'claude-code', 'claude-code'],
    ['Codex', 'codex', 'codex'],
    ['Antigravity CLI', 'antigravity-cli', 'antigravity'],
    ['Amp', 'amp', 'amp'],
    ['Factory', 'factory', 'factory'],
    ['MCP client', 'mcp-client', 'mcp'],
  ],
  workspaces: [
    ['Capy Captains', 'capy-captain', 'capy'],
    ['Orca', 'orca', 'orca'],
    ['Conductor', 'conductor', 'conductor'],
    ['Paseo', 'paseo', 'paseo'],
    ['Herdr', 'herdr', 'herdr'],
    ['Rex', 'rex', 'rex'],
    ['Paradev', 'paradev', 'paradev'],
    ['Happy', 'happy', 'happy'],
    ['Orchestrator', 'orchestrator', 'orchestrator'],
    ['Devin', 'devin', 'devin'],
    ['Tembo', 'tembo', 'tembo'],
    ['Hoplite', 'hoplite', 'hoplite'],
    ['Agent of Empires', 'agent-of-empires', 'agent-of-empires'],
    ['bb', 'bb', 'bb'],
    ['boxes.dev', 'boxes', 'boxes'],
    ['Claude Squad', 'claude-squad', 'claude-squad'],
    ['cmux', 'cmux', 'cmux'],
    ['Emdash', 'emdash', 'emdash'],
    ['Maestro', 'maestro', 'maestro'],
    ['MonoCode', 'monocode', 'monocode'],
    ['Multica', 'multica', 'multica'],
    ['OpenChamber', 'openchamber', 'openchamber'],
    ['Traycer', 'traycer', 'traycer'],
  ],
  chat: [
    ['Slack', 'slack', 'slack'],
    ['Discord', 'discord', 'discord'],
    ['Telegram', 'telegram', 'telegram'],
    ['WeChat ClawBot', 'wechat', 'wechat'],
  ],
  events: [
    ['GitHub', 'github', 'github'],
    ['Webhooks', 'webhooks', 'webhook'],
  ],
} as const satisfies Record<string, readonly Entry[]>;

type GroupLabels = readonly [string, string, string, string, string];

const labels = {
  en: ['Assistants', 'Terminal agents', 'Agent workspaces', 'Chat platforms', 'Events'],
  de: ['Assistenten', 'Terminal-Agenten', 'Agenten-Arbeitsbereiche', 'Chatplattformen', 'Ereignisse'],
  es: ['Asistentes', 'Agentes de terminal', 'Espacios de trabajo de agentes', 'Plataformas de chat', 'Eventos'],
  fr: ['Assistants', 'Agents de terminal', 'Espaces de travail d’agents', 'Plateformes de messagerie', 'Événements'],
  ja: ['AI アシスタント', 'ターミナルエージェント', 'エージェントワークスペース', 'チャットサービス', 'イベント'],
  ko: ['AI 어시스턴트', '터미널 에이전트', '에이전트 워크스페이스', '채팅 플랫폼', '이벤트'],
  'zh-Hans': ['AI 助手', '终端智能体', '智能体工作台', '聊天平台', '事件来源'],
  'zh-Hant': ['AI 助理', '終端機代理', '代理工作台', '聊天平台', '事件來源'],
} satisfies Record<Locale, GroupLabels>;

const anotherApp = {
  en: 'Connect another app',
  de: 'Weitere App verbinden',
  es: 'Conectar otra app',
  fr: 'Connecter une autre application',
  ja: 'ほかのアプリを接続する',
  ko: '다른 앱 연결',
  'zh-Hans': '连接其他应用',
  'zh-Hant': '連接其他應用程式',
} satisfies Record<Locale, string>;

const more = {
  en: 'More',
  de: 'Mehr',
  es: 'Más',
  fr: 'Plus',
  ja: 'その他',
  ko: '더 보기',
  'zh-Hans': '更多',
  'zh-Hant': '更多',
} satisfies Record<Locale, string>;

const aliases = new Map([
  ['chatgpt-dots', 'dots'],
  ['capy', 'capy-captain'],
  ['gemini', 'antigravity-cli'],
  ['gemini-cli', 'antigravity-cli'],
]);

const isAvatar = (mark: Mark): mark is keyof typeof avatars => mark in avatars;

function ConnectMark({ mark }: { mark: Mark }) {
  const className = `${styles.mark} rounded-full!`;
  if (isAvatar(mark)) {
    return (
      <span className={`swb-mark-tile swb-mark-avatar mark-halo ${className}`} data-tone={markTone(mark === 'capy' ? 'slack-avatars/capy.png' : avatars[mark].slice(1))} aria-hidden="true">
        <img src={avatars[mark]} alt="" />
      </span>
    );
  }
  if (mark === 'mcp') {
    const Glyph = glyphs[mark];
    return (
      <span className={`swb-mark-tile ${className}`} aria-hidden="true">
        <Glyph className="swb-mark-glyph [stroke-width:2.5]" style={glyphSize(mark)} />
      </span>
    );
  }
  return <MarkTile kind={mark} className={className} />;
}

export function ConnectPicker({ lang }: { lang: Locale }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const sync = () => {
      const ids = new URLSearchParams(window.location.search).get('agents')?.split(',') ?? [];
      setSelected(new Set(ids.map((id) => aliases.get(id) ?? id)));
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  return (
    <div className="not-prose space-y-5" data-connect-picker>
      {Object.entries(groups).map(([group, entries], index) => (
        <section key={group} aria-labelledby={`connect-group-${group}`}>
          <h2 id={`connect-group-${group}`} className="mb-2 font-semibold">{labels[lang][index]}</h2>
          <div className={styles.grid}>
            {entries.map(([name, slug, mark]) => (
              <a key={slug} className={`${styles.tile} gap-1! px-1! text-[.8125rem]!`} data-selected={selected.has(slug) || undefined}
                href={localize(lang, `/docs/setup/${slug}`)}>
                <ConnectMark mark={mark} />
                <span className="min-w-0 whitespace-normal">{name}</span>
              </a>
            ))}
            <a className={`${styles.tile} gap-1! px-1! text-[.8125rem]!`} data-connect-more
              href={localize(lang, '/docs/setup/connect-another-app')} aria-label={anotherApp[lang]}>
              <span className={`swb-mark-tile ${styles.mark} rounded-full!`} aria-hidden="true">
                <Plus className="swb-mark-glyph text-fd-muted-foreground [stroke-width:2.5]" />
              </span>
              <span className="min-w-0 whitespace-normal">{more[lang]}</span>
            </a>
          </div>
        </section>
      ))}
    </div>
  );
}
