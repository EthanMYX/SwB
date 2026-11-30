import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';
import { createMDX } from 'fumadocs-mdx/next';
import { i18n } from './lib/i18n';
import { oldDocRedirects } from './lib/docs-legacy';
import { promptSourceFiles, readPromptFile } from './lib/prompt-source';
import { setupAliases } from './lib/setup-links';

const locales = i18n.languages.filter((lang) => lang !== i18n.defaultLanguage).join('|');
const markdown = (prefix: string, targetPrefix = prefix) => [
  { source: `${prefix}/docs.mdx`, destination: `/llms.mdx${targetPrefix}/docs` },
  { source: `${prefix}/docs/:slug+.mdx`, destination: `/llms.mdx${targetPrefix}/docs/:slug+` },
  { source: `${prefix}/about.mdx`, destination: `/llms.mdx${targetPrefix}/about` },
];

const docsDirectory = new URL('../docs/', import.meta.url);
function setupPages(directory: URL) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => entry.isDirectory() ? existsSync(new URL(`${entry.name}/index.mdx`, directory)) ? [entry.name] : [] : /^(?!index\.).+\.mdx$/.test(entry.name) ? [entry.name.slice(0, -4)] : []);
}
const pinnedVersions = readdirSync(new URL('versions/', docsDirectory));
const pinnedSetupRedirects = pinnedVersions.flatMap((version) => i18n.languages.flatMap((lang) => {
  const pinned = new Set(setupPages(new URL(`versions/${version}/${lang}/setup/`, docsDirectory)));
  const prefix = lang === i18n.defaultLanguage ? '' : `/${lang}`;
  return setupPages(new URL(`${lang}/setup/`, docsDirectory)).filter((id) => !pinned.has(id)).map((id) =>
    ({ source: `${prefix}/docs/v${version}/setup/${id}`, destination: `${prefix}/docs/setup/${id}`, permanent: true }));
}));

const config: NextConfig = {
  turbopack: {
    resolveAlias: { 'lucide-react': './node_modules/lucide-react' },
  },
  async rewrites() {
    const locale = `/:lang(${locales})`;
    return {
      beforeFiles: [
        ...markdown(''),
        ...markdown('/en', ''),
        ...markdown(locale),
        { source: '/en/llms-full.txt', destination: '/llms-full.txt' },
        { source: '/', destination: '/en' },
        { source: '/docs/:slug*', destination: '/en/docs/:slug*' },
        { source: '/about', destination: '/en/about' },
      ],
    };
  },
  async redirects() {
    const localized = `/:lang(${i18n.languages.join('|')})`;
    const nonEnglish = `/:lang(${locales})`;
    const agents = [{ type: 'query' as const, key: 'agents' }];
    return [
      ...pinnedSetupRedirects,
      ...['', `${localized}`].flatMap((prefix) => {
        const to = prefix ? '/:lang' : '';
        return [
          ...['/docs/connect', '/docs/setup', '/docs/blocks'].map((source) =>
            ({ source: `${prefix}${source}`, has: agents, destination: `${to}/docs/get-started`, permanent: true })),
          ...['/connect', '/setup'].map((source) =>
            ({ source: `${prefix}${source}`, destination: `${to}/docs/get-started`, permanent: true })),
          { source: `${prefix}/setup/:id`, destination: `${to}/docs/setup/:id`, permanent: true },
        ];
      }),
      { source: '/docs/about', destination: '/about', permanent: true },
      { source: `${localized}/docs/about`, destination: '/:lang/about', permanent: true },
      { source: '/docs/trademarks', destination: '/about', permanent: true },
      { source: `${localized}/docs/trademarks`, destination: '/:lang/about', permanent: true },
      { source: '/docs/trademarks.mdx', destination: '/about.mdx', permanent: true },
      { source: `${localized}/docs/trademarks.mdx`, destination: '/:lang/about.mdx', permanent: true },
      { source: '/llms.mdx/docs/trademarks', destination: '/llms.mdx/about', permanent: true },
      { source: `/llms.mdx${nonEnglish}/docs/trademarks`, destination: '/llms.mdx/:lang/about', permanent: true },
      ...[
        ...oldDocRedirects,
        ['/docs/self-hosting', '/docs/deploy'],
        ['/docs/setup/cloudflare', '/docs/cloudflare'],
        ['/docs/setup/connect-another-agent-app', '/docs/setup/connect-another-app'],
        ...[...setupAliases].map(([alias, id]) => [`/docs/setup/${alias}`, `/docs/setup/${id}`]),
      ].flatMap(([from, to]) => [
        { source: from, destination: to, permanent: true },
        { source: `${localized}${from}`, destination: `/:lang${to}`, permanent: true },
        ...['.md', '.mdx'].flatMap((extension) => [
          { source: `${from}${extension}`, destination: `${to}.mdx`, permanent: true },
          { source: `${localized}${from}${extension}`, destination: `/:lang${to}.mdx`, permanent: true },
        ]),
        { source: `/llms.mdx${from}`, destination: `/llms.mdx${to}`, permanent: true },
        { source: `/llms.mdx/en${from}`, destination: `/llms.mdx${to}`, permanent: true },
        { source: `/llms.mdx${nonEnglish}${from}`, destination: `/llms.mdx/:lang${to}`, permanent: true },
      ]),
    ];
  },
};

export default function nextConfig(phase: string) {
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_BUILD) {
    const directory = new URL('./.generated/', import.meta.url);
    const target = new URL('prompts.json', directory);
    const bundle = JSON.stringify({
      prompts: Object.fromEntries(promptSourceFiles().map((file) => [file, readPromptFile(file)])),
      frozenPrompts: Object.fromEntries(promptSourceFiles(true).map((file) => [file, readPromptFile(file, true)])),
      wakePrompt: readFileSync(new URL('../guides/routine-stub.txt', import.meta.url), 'utf8').trimEnd(),
    });
    if (!existsSync(target) || readFileSync(target, 'utf8') !== bundle) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(target, bundle);
    }
  }
  return createMDX()(config);
}
