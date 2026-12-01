import { appFacts } from './app-facts';
import type { Locale } from './i18n';
import type { Mark } from '@/components/app-mark';

type Entry = readonly [name: string, slug: string, mark: Mark, prompt: string];

export const appGroups = {
  assistants: [
    ['Claude', 'claude', 'claude', 'claude'],
    ['ChatGPT', 'chatgpt', 'chatgpt', 'chatgpt'],
    ['ChatGPT dots', 'dots', 'dots', 'dots'],
    ['Muse', 'muse', 'muse', 'muse'],
    ['Grok', 'grok', 'grok', 'grok'],
    ['Grok Bot', 'grok-bot', 'grok-bot', 'grok-bot'],
    ['OpenClaw', 'openclaw', 'openclaw', 'openclaw'],
  ],
  coding: [
    ['Claude Code', 'claude-code', 'claude-code', 'claude-code'],
    ['Codex', 'codex', 'codex', 'codex'],
    ['Antigravity CLI', 'antigravity-cli', 'antigravity', 'antigravity-cli'],
    ['Amp', 'amp', 'amp', 'amp'],
    ['Factory', 'factory', 'factory', 'factory'],
    ['Devin', 'devin', 'devin', 'devin'],
  ],
  managers: [
    ['Capy Captain', 'capy-captain', 'capy', 'capy-captain'],
    ['Claude Projects', 'claude-project', 'claude', 'claude-project'],
    ['Orca', 'orca', 'orca', 'orca'],
    ['Conductor', 'conductor', 'conductor', 'conductor'],
    ['Paseo', 'paseo', 'paseo', 'paseo'],
    ['Herdr', 'herdr', 'herdr', 'herdr'],
    ['Rex', 'rex', 'rex', 'rex'],
    ['Paradev', 'paradev', 'paradev', 'paradev'],
    ['Happy', 'happy', 'happy', 'happy'],
    ['Orchestrator', 'orchestrator', 'orchestrator', 'orchestrator'],
    ['Tembo', 'tembo', 'tembo', 'tembo'],
    ['Hoplite', 'hoplite', 'hoplite', 'hoplite'],
    ['Agent of Empires', 'agent-of-empires', 'agent-of-empires', 'agent-of-empires'],
    ['bb', 'bb', 'bb', 'bb'],
    ['boxes.dev', 'boxes', 'boxes', 'boxes'],
    ['Claude Squad', 'claude-squad', 'claude-squad', 'claude-squad'],
    ['cmux', 'cmux', 'cmux', 'cmux'],
    ['Emdash', 'emdash', 'emdash', 'emdash'],
    ['Maestro', 'maestro', 'maestro', 'maestro'],
    ['MonoCode', 'monocode', 'monocode', 'monocode'],
    ['Multica', 'multica', 'multica', 'multica'],
    ['OpenChamber', 'openchamber', 'openchamber', 'openchamber'],
    ['Traycer', 'traycer', 'traycer', 'traycer'],
  ],
  chat: [
    ['Slack', 'slack', 'slack', 'slack'],
    ['Discord', 'discord', 'discord', 'discord'],
    ['Telegram', 'telegram', 'telegram', 'telegram'],
    ['Feishu / Lark', 'lark', 'lark', 'lark'],
    ['Matrix', 'matrix', 'matrix', 'matrix'],
    ['WeChat ClawBot', 'wechat', 'wechat', 'wechat'],
    ['iMessage', 'imessage', 'imessage', 'imessage'],
  ],
  events: [
    ['GitHub', 'github', 'github', 'github'],
    ['Webhooks', 'webhooks', 'webhook', 'webhook'],
  ],
} as const satisfies Record<string, readonly Entry[]>;

export const commonApps = [
  ['MCP client', 'mcp-client', 'mcp', 'mcp-client'],
] as const satisfies readonly Entry[];

type GroupLabels = readonly [string, string, string, string, string];

export const groupLabels = {
  en: ['Assistants', 'Coding agents', 'Agent managers', 'Chat platforms', 'Events'],
  de: ['Assistenten', 'Coding-Agenten', 'Agenten-Manager', 'Chatplattformen', 'Ereignisse'],
  es: ['Asistentes', 'Agentes de programación', 'Gestores de agentes', 'Plataformas de chat', 'Eventos'],
  fr: ['Assistants', 'Agents de code', 'Gestionnaires d’agents', 'Plateformes de messagerie', 'Événements'],
  ja: ['AI アシスタント', 'コーディングエージェント', 'エージェント管理ツール', 'チャットサービス', 'イベント'],
  ko: ['AI 어시스턴트', '코딩 에이전트', '에이전트 관리 도구', '채팅 플랫폼', '이벤트'],
  'zh-Hans': ['AI 助手', '编程智能体', '智能体管理工具', '聊天平台', '事件来源'],
  'zh-Hant': ['AI 助理', '程式開發代理', '代理管理工具', '聊天平台', '事件來源'],
} satisfies Record<Locale, GroupLabels>;

export const commonLabel = {
  en: 'Connect another app',
  de: 'Weitere App verbinden',
  es: 'Conectar otra app',
  fr: 'Connecter une autre application',
  ja: 'ほかのアプリを接続する',
  ko: '다른 앱 연결',
  'zh-Hans': '连接其他应用',
  'zh-Hant': '連接其他應用程式',
} satisfies Record<Locale, string>;

export const appChoices = [...Object.values(appGroups), commonApps].flatMap((entries) =>
  entries.map(([name, id, mark, prompt]) => ({ id, name, mark, prompt, facts: appFacts[id] })));
