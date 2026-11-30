export const heroApps = [
  { kind: 'slack', label: 'Slack', group: 'chat' },
  { kind: 'amp', label: 'Amp', group: 'terminal' },
  { kind: 'codex', label: 'Codex', group: 'terminal' },
  { kind: 'discord', label: 'Discord', group: 'chat' },
  { kind: 'herdr', label: 'Herdr', group: 'workspace' },
  { kind: 'antigravity', label: 'Antigravity CLI', group: 'terminal' },
  { kind: 'orca', label: 'Orca', group: 'workspace' },
  { kind: 'telegram', label: 'Telegram', group: 'chat' },
  { kind: 'matrix', label: 'Matrix', group: 'chat' },
  { kind: 'dots', label: 'ChatGPT dots', group: 'assistant' },
  { kind: 'github', label: 'GitHub', group: 'event' },
  { kind: 'rex', label: 'Rex', group: 'workspace' },
  { kind: 'grok', label: 'Grok', group: 'assistant' },
  { kind: 'imessage', label: 'iMessage', group: 'chat' },
  { kind: 'paseo', label: 'Paseo', group: 'workspace' },
  { kind: 'claude-code', label: 'Claude Code', group: 'terminal' },
  { kind: 'wechat', label: 'WeChat ClawBot', group: 'chat' },
  { kind: 'muse', label: 'Muse', group: 'assistant' },
  { kind: 'conductor', label: 'Conductor', group: 'workspace' },
  { kind: 'lark', label: 'Feishu / Lark', group: 'chat' },
  { kind: 'capy', label: 'Capy Captains', group: 'workspace' },
  { kind: 'webhook', label: 'Webhooks', group: 'event' },
  { kind: 'grok-bot', label: 'Grok Bot', group: 'assistant' },
  { kind: 'mcp', label: 'MCP client', group: 'client' },
  { kind: 'openclaw', label: 'OpenClaw', group: 'assistant' },
  { kind: 'claude', label: 'Claude', group: 'assistant' },
  { kind: 'chatgpt', label: 'ChatGPT', group: 'assistant' },
] as const;

export type HeroApp = typeof heroApps[number]['kind'];
export const heroMarks: HeroApp[] = heroApps.map(({ kind }) => kind);
export const heroAgents: HeroApp[] = heroApps.flatMap(({ kind, group }) => ['assistant', 'terminal', 'workspace'].includes(group) ? [kind] : []);
