import { appFacts } from './app-facts';
import type { Locale } from './i18n';
import type { Mark } from '@/components/app-mark';

type Entry = readonly [name: string, slug: string, mark: Mark, prompt: string];

export const appGroups = {
  assistants: [
    ['Claude Projects', 'claude-project', 'claude', 'claude-project'],
    ['Claude', 'claude', 'claude', 'claude'],
    ['ChatGPT', 'chatgpt', 'chatgpt', 'chatgpt'],
    ['ChatGPT dots', 'dots', 'dots', 'dots'],
    ['Muse', 'muse', 'muse', 'muse'],
    ['Grok', 'grok', 'grok', 'grok'],
    ['Grok Bot', 'grok-bot', 'grok-bot', 'grok-bot'],
    ['OpenClaw', 'openclaw', 'openclaw', 'openclaw'],
  ],
  terminal: [
    ['Claude Code', 'claude-code', 'claude-code', 'coding-agent'],
    ['Codex', 'codex', 'codex', 'coding-agent'],
    ['Antigravity CLI', 'antigravity-cli', 'antigravity', 'coding-agent'],
    ['Amp', 'amp', 'amp', 'amp'],
    ['Factory', 'factory', 'factory', 'coding-agent'],
    ['MCP client', 'mcp-client', 'mcp', 'mcp-client'],
  ],
  workspaces: [
    ['Capy Captains', 'capy-captain', 'capy', 'capy-captain'],
    ['Orca', 'orca', 'orca', 'orca'],
    ['Conductor', 'conductor', 'conductor', 'conductor'],
    ['Paseo', 'paseo', 'paseo', 'paseo'],
    ['Herdr', 'herdr', 'herdr', 'coding-agent'],
    ['Rex', 'rex', 'rex', 'rex'],
    ['Paradev', 'paradev', 'paradev', 'coding-agent'],
    ['Happy', 'happy', 'happy', 'coding-agent'],
    ['Orchestrator', 'orchestrator', 'orchestrator', 'coding-agent'],
    ['Devin', 'devin', 'devin', 'agent-tool'],
    ['Tembo', 'tembo', 'tembo', 'agent-tool'],
    ['Hoplite', 'hoplite', 'hoplite', 'agent-tool'],
    ['Agent of Empires', 'agent-of-empires', 'agent-of-empires', 'coding-agent'],
    ['bb', 'bb', 'bb', 'coding-agent'],
    ['boxes.dev', 'boxes', 'boxes', 'agent-tool'],
    ['Claude Squad', 'claude-squad', 'claude-squad', 'coding-agent'],
    ['cmux', 'cmux', 'cmux', 'coding-agent'],
    ['Emdash', 'emdash', 'emdash', 'coding-agent'],
    ['Maestro', 'maestro', 'maestro', 'coding-agent'],
    ['MonoCode', 'monocode', 'monocode', 'coding-agent'],
    ['Multica', 'multica', 'multica', 'coding-agent'],
    ['OpenChamber', 'openchamber', 'openchamber', 'coding-agent'],
    ['Traycer', 'traycer', 'traycer', 'coding-agent'],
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

type GroupLabels = readonly [string, string, string, string, string];

export const groupLabels = {
  en: ['Assistants', 'Terminal agents', 'Agent workspaces', 'Chat platforms', 'Events'],
  de: ['Assistenten', 'Terminal-Agenten', 'Agenten-Arbeitsbereiche', 'Chatplattformen', 'Ereignisse'],
  es: ['Asistentes', 'Agentes de terminal', 'Espacios de trabajo de agentes', 'Plataformas de chat', 'Eventos'],
  fr: ['Assistants', 'Agents de terminal', 'Espaces de travail d’agents', 'Plateformes de messagerie', 'Événements'],
  ja: ['AI アシスタント', 'ターミナルエージェント', 'エージェントワークスペース', 'チャットサービス', 'イベント'],
  ko: ['AI 어시스턴트', '터미널 에이전트', '에이전트 워크스페이스', '채팅 플랫폼', '이벤트'],
  'zh-Hans': ['AI 助手', '终端智能体', '智能体工作台', '聊天平台', '事件来源'],
  'zh-Hant': ['AI 助理', '終端機代理', '代理工作台', '聊天平台', '事件來源'],
} satisfies Record<Locale, GroupLabels>;

export const appChoices = Object.values(appGroups).flatMap((entries) =>
  entries.map(([name, id, mark, prompt]) => ({ id, name, mark, prompt, facts: appFacts[id] })));
