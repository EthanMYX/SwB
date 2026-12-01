import { notFound } from 'next/navigation';
import { DocsDrawer } from '@/components/docs-drawer';
import { DocsShell } from '@/components/docs-shell';
import { DocsSiteHeader } from '@/components/docs-version-control';
import { SiteFooter } from '@/components/site-footer';
import { isLocale } from '@/lib/i18n';
import { docsLoaders, docsVersionPages, repository } from '@/lib/source';

export default async function Layout({ params, children }: LayoutProps<'/[lang]'>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  const available = [...docsLoaders].filter(([, source]) => source.getPage([], lang));
  const trees = Object.fromEntries(available.map(([version, source]) => [version, source.getPageTree(lang)]));
  const versions = docsVersionPages(lang);
  return (
    <DocsDrawer>
      <DocsSiteHeader lang={lang} repository={repository} versions={versions} />
      <div className="swb-docs-frame">
        <DocsShell trees={trees}>{children}</DocsShell>
        <SiteFooter lang={lang} />
      </div>
    </DocsDrawer>
  );
}
