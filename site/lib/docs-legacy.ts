import legacyFragments from './docs-legacy-fragments.json';
import { localize, type Locale } from './i18n';

export const oldDocRedirects = [
  ['/docs/blocks', '/docs/connect'],
  ['/docs/setup', '/docs/connect'],
  ...['slack', 'discord', 'telegram', 'wechat', 'github', 'webhooks', 'matrix', 'imessage', 'lark'].map((app) =>
    [`/docs/blocks/${app}`, `/docs/setup/${app}`]),
] as const;

export const oldDocAliases: Readonly<Record<string, string>> = {
  'blocks/coding-agents': 'setup/claude-code',
  'blocks/local-sessions': 'local-sessions',
  'blocks/claude': 'setup/claude',
  'blocks/chatgpt': 'setup/chatgpt',
  'blocks/grok': 'setup/grok',
  'blocks/capy': 'setup/capy-captain',
};

export function legacyFragmentTargets(lang: Locale, slug: string) {
  const source = slug.split('/').at(-1);
  if (source !== 'claude' && source !== 'chatgpt' && source !== 'grok' && source !== 'capy') return;
  return Object.fromEntries(Object.entries(legacyFragments[lang][source]).map(([id, target]) =>
    [id, localize(lang, `/docs/setup/${target}`)]));
}
