'use client';

import { Plus, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import capy from '../../src/switchboard/slack/avatars/capy.png';
import { localize, type Locale } from '@/lib/i18n';
import { MarkTile, type MarkKind } from './mark-tile';
import styles from './app-picker.module.css';

const avatars = {
  capy: capy.src,
  amp: '/avatars/amp.png',
  orca: '/avatars/orca.png',
  paseo: '/avatars/paseo.png',
  conductor: '/avatars/conductor.png',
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
    ['Capy Captains', 'capy-captain', 'capy'],
  ],
  terminal: [
    ['Claude Code', 'claude-code', 'claude-code'],
    ['Codex', 'codex', 'codex'],
    ['Gemini CLI', 'gemini-cli', 'gemini'],
    ['MCP client', 'mcp-client', 'mcp'],
  ],
  agentApps: [
    ['Amp', 'amp', 'amp'],
    ['Orca', 'orca', 'orca'],
    ['Paseo', 'paseo', 'paseo'],
    ['Conductor', 'conductor', 'conductor'],
    ['OpenClaw', 'openclaw', 'openclaw'],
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
  en: ['Assistants', 'Terminal agents', 'Agent apps', 'Chat platforms', 'Events'],
  de: ['Assistenten', 'Terminal-Agenten', 'Apps für Agenten', 'Chatplattformen', 'Ereignisse'],
  es: ['Asistentes', 'Agentes de terminal', 'Aplicaciones para agentes', 'Plataformas de chat', 'Eventos'],
  fr: ['Assistants', 'Agents de terminal', 'Applications pour agents', 'Plateformes de messagerie', 'Événements'],
  ja: ['AI アシスタント', 'ターミナルエージェント', 'エージェント管理アプリ', 'チャットサービス', 'イベント'],
  ko: ['AI 어시스턴트', '터미널 에이전트', '에이전트 관리 앱', '채팅 플랫폼', '이벤트'],
  'zh-Hans': ['AI 助手', '终端智能体', '智能体应用', '聊天平台', '事件来源'],
  'zh-Hant': ['AI 助理', '終端機代理', '代理應用程式', '聊天平台', '事件來源'],
} satisfies Record<Locale, GroupLabels>;

const anotherApp = {
  en: 'Connect another agent app',
  de: 'Weitere Agenten-App verbinden',
  es: 'Conectar otra aplicación para agentes',
  fr: 'Connecter une autre application pour agents',
  ja: '別のエージェント管理アプリを接続',
  ko: '다른 에이전트 관리 앱 연결',
  'zh-Hans': '连接其他智能体应用',
  'zh-Hant': '連接其他代理應用程式',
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
  ['gemini', 'gemini-cli'],
]);

function ConnectMark({ mark }: { mark: Mark }) {
  const className = `${styles.mark} rounded-full!`;
  if (mark === 'capy' || mark === 'amp' || mark === 'orca' || mark === 'paseo' || mark === 'conductor') {
    return (
      <span className={`swb-mark-tile swb-mark-avatar ${className}`} aria-hidden="true">
        <img src={avatars[mark]} alt="" />
      </span>
    );
  }
  if (mark === 'mcp') {
    const Glyph = glyphs[mark];
    return (
      <span className={`swb-mark-tile ${className}`} aria-hidden="true">
        <Glyph className="swb-mark-glyph [stroke-width:2.5]" />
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
            {group === 'agentApps' && (
              <a className={`${styles.tile} gap-1! px-1! text-[.8125rem]!`} data-connect-more
                href={localize(lang, '/docs/setup/connect-another-agent-app')} aria-label={anotherApp[lang]}>
                <span className={`swb-mark-tile ${styles.mark} rounded-full!`} aria-hidden="true">
                  <Plus className="swb-mark-glyph text-fd-muted-foreground [stroke-width:2.5]" />
                </span>
                <span className="min-w-0 whitespace-normal">{more[lang]}</span>
              </a>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
