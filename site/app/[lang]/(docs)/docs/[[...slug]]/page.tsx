import { notFound } from 'next/navigation';
import { Document } from '@/components/document';
import { LegacyDocRedirect } from '@/components/legacy-doc-redirect';
import { docsLoaders, docsPage, latestPageHref } from '@/lib/source';
import { latestDocsKey } from '@/lib/docs-version';
import { isLocale, localize, locales } from '@/lib/i18n';
import { legacyFragmentTargets, oldDocAliases } from '@/lib/docs-legacy';
import { pageMetadata } from '@/lib/metadata';

type Props = PageProps<'/[lang]/docs/[[...slug]]'>;

export const dynamicParams = false;

async function getPage(params: Props['params']) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const path = slug?.join('/') ?? '';
  const canonical = Object.hasOwn(oldDocAliases, path) ? oldDocAliases[path] : undefined;
  const doc = docsPage(canonical?.split('/') ?? slug, lang);
  if (!doc) notFound();
  return { lang, ...doc, fragments: canonical ? legacyFragmentTargets(lang, path) : undefined };
}

export function generateStaticParams() {
  const aliases = locales.flatMap((lang) => Object.keys(oldDocAliases).map((path) => ({ lang, slug: path.split('/') })));
  return [...aliases, ...[...docsLoaders].flatMap(([version, versionLoader]) =>
    version === latestDocsKey
      ? [...locales.map((lang) => ({ lang, slug: [] })), ...versionLoader.generateParams().filter(({ slug }) => slug.join('/') !== 'about')]
      : versionLoader.generateParams().map(({ lang, slug }) => ({ lang, slug: [`v${version}`, ...slug] })),
  )];
}

export async function generateMetadata({ params }: Props) {
  const { lang, page, version, versionLoader } = await getPage(params);
  const root = !(await params).slug?.length;
  const url = root ? localize(lang, '/docs') : page.url;
  return pageMetadata(lang, url, page.data.title, page.data.description, {
    url,
    hrefFor: (locale) => root ? localize(locale, '/docs') : versionLoader.getPage(page.slugs, locale)?.url,
    defaultHref: version === latestDocsKey ? undefined : latestPageHref(page.slugs),
    markdown: version === latestDocsKey,
  });
}

export default async function Page({ params }: Props) {
  const { page, version, fragments } = await getPage(params);
  if (!fragments) return <Document page={page} version={version} />;
  return <>
    <LegacyDocRedirect href={page.url} fragments={fragments} />
    <Document page={page} version={version} />
  </>;
}
