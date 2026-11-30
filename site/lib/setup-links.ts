import { appChoices } from './app-groups';
import { localize, type Locale } from './i18n';

export const setupAliases: ReadonlyMap<string, string> = new Map([
  ['chatgpt-dots', 'dots'],
  ['capy', 'capy-captain'],
  ['antigravity', 'antigravity-cli'],
  ['gemini', 'antigravity-cli'],
  ['gemini-cli', 'antigravity-cli'],
  ['mcp', 'mcp-client'],
  ['webhook', 'webhooks'],
]);

const setupIds = new Set<string>(appChoices.map(({ id }) => id));

export function setupId(id: string) {
  const canonical = setupAliases.get(id) ?? id;
  return setupIds.has(canonical) ? canonical : undefined;
}

export function setupIdsFrom(ids: Iterable<string>) {
  return [...new Set([...ids].flatMap((id) => setupId(id) ?? []))];
}

export function getStartedHref(lang: Locale, ids: Iterable<string> = []) {
  const agents = setupIdsFrom(ids);
  const page = localize(lang, '/docs/get-started');
  return agents.length ? `${page}?agents=${agents.join(',')}` : page;
}

export function setupHref(lang: Locale, id: string) {
  return localize(lang, `/docs/setup/${setupId(id) ?? id}`);
}
