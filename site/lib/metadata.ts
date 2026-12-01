import type { Metadata } from 'next';
import { locales, localize, type Locale } from './i18n';
import { siteUrl } from './urls';

export const ogImages: Record<Locale, string> = {
  en: 'swb-hero-en-bcd2305d.png',
  'zh-Hans': 'swb-hero-zh-hans-b8852517.png',
  'zh-Hant': 'swb-hero-zh-hant-dafdeefe.png',
  es: 'swb-hero-es-fa85f1e5.png',
  fr: 'swb-hero-fr-ca4ebcc0.png',
  de: 'swb-hero-de-294abfca.png',
  ko: 'swb-hero-ko-56a056d2.png',
  ja: 'swb-hero-ja-85756771.png',
};

export function languageAlternates(hrefFor: (lang: Locale) => string | undefined, defaultHref = hrefFor('en')) {
  const alternates: Record<string, string> = {};
  for (const lang of locales) {
    const href = hrefFor(lang);
    if (href) alternates[lang] = new URL(href, siteUrl).href;
  }
  if (defaultHref) alternates['x-default'] = new URL(defaultHref, siteUrl).href;
  return alternates;
}

export function pageMetadata(
  lang: Locale,
  path: string,
  title: string,
  description?: string,
  page?: { url: string; hrefFor: (lang: Locale) => string | undefined; defaultHref?: string; markdown?: boolean },
): Metadata {
  const url = page?.url ?? localize(lang, path);
  const image = new URL(`/og/${ogImages[lang]}`, siteUrl).href;

  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: languageAlternates(page?.hrefFor ?? ((lang) => localize(lang, path)), page?.defaultHref),
      types: page && page.markdown !== false ? { 'text/markdown': `${page.url}.mdx` } : undefined,
    },
    openGraph: {
      title,
      description,
      type: 'website',
      siteName: 'SwB',
      url,
      locale: { en: 'en_US', 'zh-Hans': 'zh_CN', 'zh-Hant': 'zh_TW', es: 'es_ES', fr: 'fr_FR', de: 'de_DE', ko: 'ko_KR', ja: 'ja_JP' }[lang],
      images: [{ url: image, alt: 'SwB', width: 2400, height: 1260 }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}
