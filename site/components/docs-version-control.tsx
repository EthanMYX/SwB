'use client';

import { usePathname } from 'fumadocs-core/framework';
import { Popover, PopoverClose, PopoverTrigger } from 'fumadocs-ui/components/ui/popover';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { docsRoot, docsVersionAtPath, docsVersionLabel, latestDocsKey } from '@/lib/docs-version';
import { isDocsPath, localize, type Locale } from '@/lib/i18n';
import { headerLinks } from '@/lib/layout.shared';
import { HeaderControl, HeaderPopover, HeaderVersionLabel, headerVersionButton, sheetItem, sheetLabels } from './header-controls';
import { SiteHeader } from './site-header';

const labels = {
  en: { version: 'Docs version', latest: 'latest' },
  'zh-Hans': { version: '文档版本', latest: '最新版' },
  'zh-Hant': { version: '文件版本', latest: '最新版' },
  es: { version: 'Versión de la documentación', latest: 'actual' },
  fr: { version: 'Version de la documentation', latest: 'actuelle' },
  de: { version: 'Dokumentationsversion', latest: 'aktuell' },
  ko: { version: '문서 버전', latest: '최신' },
  ja: { version: 'ドキュメントのバージョン', latest: '最新版' },
} satisfies Record<Locale, { version: string; latest: string }>;

export type VersionPages = { version: string; pages: Record<string, string> }[];

function versionLinks(lang: Locale, versions: VersionPages, path: string) {
  const version = docsVersionAtPath(path);
  const current = versions.find((entry) => entry.version === version);
  const root = localize(lang, docsRoot(version));
  const slug = isDocsPath(path) && current ? path.slice(root.length + 1) : '';
  const options = versions.map(({ version, pages }) => ({
    version,
    href: slug && Object.hasOwn(pages, slug) ? pages[slug] : localize(lang, docsRoot(version)),
  }));
  return { version, current, root, options };
}

export function DocsSiteHeader({ lang, repository, versions }: { lang: Locale; repository: string; versions: VersionPages }) {
  const path = usePathname();
  const { version, current, root, options } = versionLinks(lang, versions, path);
  if (!isDocsPath(path) || !current) {
    return <SiteHeader lang={lang} repository={repository} versionControl={(sheet) => <DocsVersionControl lang={lang} version={latestDocsKey} sheet={sheet}
      options={options} />} />;
  }

  const links = headerLinks(lang, version !== latestDocsKey).map((link) => ({
    ...link,
    href: link.id === 'docs' ? root : link.id === 'setup' ? current.pages.setup ?? link.href : link.href,
  }));
  return <SiteHeader lang={lang} repository={repository} links={links} version={docsVersionLabel(version)}
    versionControl={(sheet) => <DocsVersionControl lang={lang} version={version} options={options} sheet={sheet} />} />;
}

export function FooterVersionControl({ lang, versions }: { lang: Locale; versions: VersionPages }) {
  const { version, options } = versionLinks(lang, versions, usePathname());
  return <DocsVersionControl lang={lang} version={version} options={options} footer />;
}

export function DocsVersionControl({ lang, version, options, sheet = false, footer = false }: {
  lang: Locale;
  version: string;
  options: { version: string; href: string }[];
  sheet?: boolean;
  footer?: boolean;
}) {
  const label = labels[lang];
  const latestLabel = docsVersionLabel(latestDocsKey);
  const rows = options.filter(({ version: option }) => option === latestDocsKey || docsVersionLabel(option) !== latestLabel);
  const active = docsVersionLabel(version) === latestLabel ? latestDocsKey : version;
  const row = 'flex w-full items-center justify-between gap-6 rounded-md px-2 py-1.5 text-start tabular-nums hover:bg-fd-muted focus-visible:bg-fd-muted';

  return (
    <Popover>
      {sheet ? (
        <PopoverTrigger type="button" data-sheet-item="version" className={sheetItem}
          aria-label={`${label.version} ${docsVersionLabel(version)}`}>
          <span className="flex h-5 items-center gap-0.5 text-sm tabular-nums"><span>{docsVersionLabel(version)}</span><ChevronDown className="size-3.5!" aria-hidden="true" /></span>
          <span data-sheet-label>{sheetLabels[lang].version}</span>
        </PopoverTrigger>
      ) : (
        <HeaderControl data-header-item={footer ? undefined : 'version'} className={footer ? 'size-auto! min-h-9 px-2! text-sm' : headerVersionButton}
          aria-label={`${label.version} ${docsVersionLabel(version)}`}>
          <HeaderVersionLabel version={docsVersionLabel(version)} />
        </HeaderControl>
      )}
      <HeaderPopover aria-label={label.version} className="grid w-36 min-w-0 p-1 text-sm">
        {rows.map(({ version: option, href }) => {
          const content = <><span>{docsVersionLabel(option)}</span>{option === latestDocsKey && <span className="text-xs text-fd-muted-foreground">{label.latest}</span>}</>;
          return (
            <PopoverClose key={option} asChild>
              {option === version
                ? <button type="button" className={`${row} font-medium`} aria-current="true">{content}</button>
                : <Link href={href} className={option === active ? `${row} font-medium` : row} aria-current={option === active || undefined}>{content}</Link>}
            </PopoverClose>
          );
        })}
      </HeaderPopover>
    </Popover>
  );
}
