'use client';

import { usePathname } from 'fumadocs-core/framework';
import { Popover, PopoverClose, PopoverContent } from 'fumadocs-ui/components/ui/popover';
import { LanguageSelect } from 'fumadocs-ui/layouts/shared/slots/language-select';
import { FullSearchTrigger, SearchTrigger } from 'fumadocs-ui/layouts/shared/slots/search-trigger';
import { Languages, Menu } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { latestDocsVersion } from '@/lib/docs-version';
import { localize, type Locale } from '@/lib/i18n';
import { headerLinks, navLabels } from '@/lib/layout.shared';
import { Brand } from './brand';
import { GitHubMark } from './github-mark';
import { HeaderControl, HeaderVersionLabel, headerDesktopControlPadding, headerIconButton, headerVersionButton, sheetItem, sheetLabels } from './header-controls';
import { SiteContainer } from './site-container';
import { SwbAddressControl } from './swb-address-control';

const tab = 'rounded-md px-2.5 py-2 text-sm font-medium whitespace-nowrap text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground aria-[current]:text-fd-foreground';

export function SiteHeader({ lang, repository, version = latestDocsVersion, versionControl, links = headerLinks(lang) }: {
  lang: Locale;
  repository: string;
  version?: string;
  versionControl: (sheet: boolean) => ReactNode;
  links?: ReadonlyArray<ReturnType<typeof headerLinks>[number]>;
}) {
  const path = usePathname();
  const [top, setTop] = useState(true);
  useEffect(() => {
    const sync = () => setTop(scrollY < 4);
    sync();
    addEventListener('scroll', sync, { passive: true });
    return () => removeEventListener('scroll', sync);
  }, []);
  const active = links.findLast(({ href }) => path === href || path.startsWith(`${href}/`));
  const [menuPath, setMenuPath] = useState<string | null>(null);
  return (
    <header id="nd-nav" data-top={top ? "" : undefined} className="sticky top-0 z-30 h-(--swb-header-height) bg-fd-background/95 backdrop-blur-sm transition-colors data-[top]:bg-transparent data-[top]:backdrop-blur-none">
      <SiteContainer as="nav" className="flex h-full items-center max-md:gap-3 max-md:px-5 md:gap-4">
        <Link data-header-item="brand" className="inline-flex shrink-0" href={localize(lang, '/')}><Brand name="SwB" /></Link>
        <div className="hidden items-center gap-0.5 md:flex">
          {links.map(({ id, text, href }) => (
            <Link key={id} data-header-item={id} href={href} className={tab} aria-current={href === active?.href ? 'location' : undefined}>{text}</Link>
          ))}
        </div>
        <div data-header-controls className="ml-auto grid grid-cols-[2.75rem] items-center gap-2 md:grid-cols-[2.25rem_max-content_repeat(3,2.25rem)] lg:grid-cols-[12rem_max-content_repeat(3,2.25rem)]">
          <span aria-hidden="true" className={`${headerIconButton} ${headerVersionButton} invisible max-md:hidden`}><HeaderVersionLabel version={version} /></span>
          <div data-header-item="search-icon" className="col-start-1 row-start-1 hidden md:flex lg:hidden"><SearchTrigger className={`${headerIconButton} md:[&>svg]:size-4`} /></div>
          <FullSearchTrigger data-header-item="search" className="col-start-1 row-start-1 hidden h-9 w-48 pe-1 lg:inline-flex [&_kbd]:text-center" />
          {versionControl(false)}
          <SwbAddressControl lang={lang} />
          <LanguageSelect data-header-item="language" className={`${headerIconButton} ${headerDesktopControlPadding} max-md:hidden`}><Languages aria-hidden="true" className="size-4.5" /></LanguageSelect>
          <a data-header-item="github" className={`swb-button swb-button-icon ${headerIconButton} max-md:hidden`} aria-label="GitHub" href={repository} target="_blank" rel="noreferrer">
            <GitHubMark />
          </a>
          <Popover open={menuPath === path} onOpenChange={(open) => setMenuPath(open ? path : null)}>
            <HeaderControl data-header-item="menu" className="md:hidden" aria-label={navLabels[lang].menu}>
              <Menu aria-hidden="true" className="size-5" />
            </HeaderControl>
            <PopoverContent align="end" data-header-sheet onClick={(event) => { if ((event.target as Element).closest('a[href], button[lang]')) setMenuPath(null); }}
              className="grid w-[min(20rem,calc(100vw-2.5rem))] gap-1 bg-fd-popover p-1">
              <FullSearchTrigger data-sheet-search className="h-11 w-full border-0 bg-transparent px-3 font-medium [&_kbd]:hidden" />
              {links.map(({ id, text, href }) => (
                <PopoverClose key={id} asChild>
                  <Link href={href} className={`${tab} flex min-h-11 items-center px-3`} aria-current={href === active?.href ? 'location' : undefined}>{text}</Link>
                </PopoverClose>
              ))}
              <div data-header-sheet-items className="mt-1 grid grid-cols-4 gap-1 border-t pt-2">
                {versionControl(true)}
                <LanguageSelect data-sheet-item="language" className={sheetItem}>
                  <Languages aria-hidden="true" />
                  <span data-sheet-label>{sheetLabels[lang].language}</span>
                </LanguageSelect>
                <a data-sheet-item="github" className={sheetItem} href={repository} target="_blank" rel="noreferrer">
                  <GitHubMark className="size-5" />
                  <span data-sheet-label>GitHub</span>
                </a>
                <SwbAddressControl lang={lang} sheet />
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </SiteContainer>
    </header>
  );
}
