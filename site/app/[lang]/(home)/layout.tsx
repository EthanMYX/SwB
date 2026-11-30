import { notFound } from 'next/navigation';
import { DocsSiteHeader } from '@/components/docs-version-control';
import { FooterWordmark } from '@/components/footer-wordmark';
import { isLocale } from '@/lib/i18n';
import { docsVersionPages } from '@/lib/source';
import { repository } from '@/lib/urls';

export default async function Layout({ params, children }: LayoutProps<'/[lang]'>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return <><DocsSiteHeader lang={lang} repository={repository} versions={docsVersionPages(lang)} />{children}<FooterWordmark /></>;
}
