import { DocsBody, DocsPage, DocsTitle, PageFooter, ViewOptionsPopover } from 'fumadocs-ui/layouts/notebook/page';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import { latestDocsKey } from '@/lib/docs-version';
import { docsLoaders, markdownUrl, repository, siteUrl, type DocsPage as DocumentPage } from '@/lib/source';
import { hasSwbExample, releaseBranch } from '@/lib/urls';
import { MdxLink } from '@/lib/mdx-address';
import type { Locale } from '@/lib/i18n';
import { useMDXComponents } from '@/mdx-components';
import footerStyles from './docs-footer.module.css';
import { DocsNavigation } from './docs-navigation';
import styles from './page-actions.module.css';
import { PersonalizedMarkdownCopy } from './personalized-docs';
import { AddressNote, SetAddressControl, SetAddressScope } from './set-address-control';
import { SetupPrompt } from './setup-prompt';
import { TranslationNote } from './translation-note';

export async function Document({ page, version = latestDocsKey }: { page: DocumentPage; version?: string }) {
  const { body: MDX, title, toc, full } = page.data;
  const hasToc = Boolean(toc?.length);
  const versionLoader = docsLoaders.get(version)!;
  const latest = version === latestDocsKey;
  const markdown = latest ? markdownUrl(page) : undefined;
  const sourcePath = latest ? page.path : `versions/${version}/${page.path}`;
  const githubUrl = `${repository}/blob/${releaseBranch}/docs/${sourcePath.split('/').map(encodeURIComponent).join('/')}`;
  const start = page.slugs.join('/') === 'get-started';
  const hasAddress = latest && !start && hasSwbExample(await page.data.getText('processed'));
  const startNext = start ? versionLoader.getPage(latest ? ['install'] : [], page.locale) : undefined;

  return (
    <DocsPage toc={toc} full={full} data-swb-toc={hasToc || undefined}
      breadcrumb={{ className: 'swb-docs-breadcrumb', includePage: true }} tableOfContent={{ enabled: hasToc }}
      tableOfContentPopover={{ enabled: hasToc }}
      footer={{ component: (
        <div className={footerStyles.navigation} data-docs-page-navigation>
          <PageFooter className={footerStyles.pagination} data-docs-pagination items={startNext ? {
            next: { name: startNext.data.title, description: startNext.data.description, url: startNext.url },
          } : undefined} />
        </div>
      ) }}>
      <DocsTitle className="font-display font-extrabold tracking-tight">{title}</DocsTitle>
      <SetAddressScope>
        <div className={styles.row} data-docs-actions>
          {markdown && <PersonalizedMarkdownCopy lang={page.locale as Locale} markdownUrl={markdown} />}
          {hasAddress && <SetAddressControl lang={page.locale as Locale} />}
          <ViewOptionsPopover className={styles.button} markdownUrl={markdown} githubUrl={githubUrl} pageUrl={new URL(markdown ?? page.url, siteUrl).href} />
          <DocsNavigation />
        </div>
        <TranslationNote lang={page.locale ?? 'en'} url={page.url} />
        {(hasAddress || (latest && start)) && <AddressNote lang={page.locale as Locale} />}
      <DocsBody className="swb-mdx">
        <MDX components={useMDXComponents({
          SetupPrompt: (props) => <SetupPrompt {...props} frozen={!latest} />,
          a: createRelativeLink(versionLoader, { ...page, path: page.path.split('/').slice(1).join('/') }, MdxLink),
        })} />
      </DocsBody>
      </SetAddressScope>
    </DocsPage>
  );
}
