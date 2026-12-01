import { createGetUrl } from 'fumadocs-core/source';
import { docsRoot, latestDocsKey } from './docs-version';
import { i18n } from './i18n';

const aboutUrl = createGetUrl('/about', i18n);

export function docsLoader(version = latestDocsKey) {
  const baseUrl = docsRoot(version);
  const docsUrl = createGetUrl(baseUrl, i18n);
  return {
    baseUrl,
    i18n,
    url: (slugs: string[], lang?: string) => version === latestDocsKey && slugs.length === 1 && slugs[0] === 'about'
      ? aboutUrl([], lang)
      : docsUrl(slugs, lang),
  };
}
