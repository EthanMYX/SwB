'use client';

import { usePathname } from 'fumadocs-core/framework';
import type { Separator } from 'fumadocs-core/page-tree';
import { useFolderDepth } from 'fumadocs-ui/components/sidebar/base';
import { TreeContextProvider, useTreeContext } from 'fumadocs-ui/contexts/tree';
import { DocsLayout, type DocsLayoutProps } from 'fumadocs-ui/layouts/notebook';
import {
  Sidebar, SidebarCollapseTrigger, SidebarTrigger, useSidebar, type SidebarProps,
} from 'fumadocs-ui/layouts/notebook/slots/sidebar';
import { useMemo } from 'react';
import { docsVersionAtPath, latestDocsKey } from '@/lib/docs-version';
import { DocsDrawerPassthrough } from './docs-drawer';
import { isLocale, localize, type Locale } from '@/lib/i18n';

const blocksOverview = {
  en: 'Overview',
  'zh-Hans': '概览',
  'zh-Hant': '總覽',
  es: 'Vista general',
  fr: 'Vue d’ensemble',
  de: 'Übersicht',
  ko: '개요',
  ja: '概要',
} satisfies Record<Locale, string>;

function DocsGroup({ item }: { item: Separator }) {
  const depth = useFolderDepth();
  if (!item.name) return <hr className="mx-2 my-3 border-fd-border" />;
  return (
    <p data-sidebar-group className="mt-3 px-2 py-1 text-sm font-semibold text-fd-foreground"
      style={{ paddingInlineStart: `calc(${2 + 3 * depth} * var(--spacing))` }}>{item.name}</p>
  );
}

function DocsSidebar(props: SidebarProps) {
  const { full } = useTreeContext();
  const [, prefix] = usePathname().split('/');
  const lang = isLocale(prefix) ? prefix : 'en';
  const pathname = usePathname();
  const overview = localize(lang, '/docs/v1.1/blocks');
  const start = localize(lang, '/docs/get-started');
  const root = localize(lang, '/docs');
  const tree = useMemo(() => ({
    ...full,
    children: full.children.map((item) => {
      if (item.type === 'page' && item.url === overview) return { ...item, name: blocksOverview[lang] };
      if (item.type === 'folder' && item.index?.url === start && pathname === root) return { ...item, index: { ...item.index, url: root } };
      return item;
    }),
  }), [full, lang, overview, start, root, pathname]);
  return <TreeContextProvider tree={tree}><Sidebar {...props} /></TreeContextProvider>;
}

export function DocsShell({ trees, children }: Pick<DocsLayoutProps, 'children'> &
  { trees: Record<string, DocsLayoutProps['tree']> }) {
  const version = docsVersionAtPath(usePathname());
  const layoutProps: DocsLayoutProps = {
    children,
    tree: trees[version] ?? trees[latestDocsKey],
    nav: { enabled: false, mode: 'top' },
    sidebar: { components: { Separator: DocsGroup } },
    slots: { sidebar: {
      provider: DocsDrawerPassthrough, root: DocsSidebar, trigger: SidebarTrigger, collapseTrigger: SidebarCollapseTrigger, useSidebar,
    } },
    themeSwitch: { enabled: false },
    i18n: false,
    containerProps: { className: 'swb-container swb-docs' },
  };
  return <DocsLayout key={version} {...layoutProps} />;
}
