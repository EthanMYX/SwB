import { notFound } from 'next/navigation';
import { DocsSiteHeader } from '@/components/docs-version-control';
import { SiteFooter } from '@/components/site-footer';
import { isLocale } from '@/lib/i18n';
import { docsVersionPages } from '@/lib/source';
import { repository } from '@/lib/urls';

export default async function Layout({ params, children }: LayoutProps<'/[lang]'>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const versions = docsVersionPages(lang);
  return <><DocsSiteHeader lang={lang} repository={repository} versions={versions} />{children}<SiteFooter lang={lang} versions={versions} /></>;
}
