import { LanguageSelect } from 'fumadocs-ui/layouts/shared/slots/language-select';
import { ThemeSwitch } from 'fumadocs-ui/layouts/shared/slots/theme-switch';
import { Languages } from 'lucide-react';
import Link from 'next/link';
import { localize, type Locale } from '@/lib/i18n';
import { landingCopy } from '@/lib/landing-copy';
import { releaseBranch, repository } from '@/lib/urls';
import { FooterVersionControl, type VersionPages } from './docs-version-control';
import { FooterWordmark } from './footer-wordmark';
import { SiteContainer } from './site-container';

export function SiteFooter({ lang, versions }: { lang: Locale; versions: VersionPages }) {
  const copy = landingCopy[lang];
  return (
    <footer data-site-footer className="border-t">
      <SiteContainer className="grid gap-3 pt-5 text-sm text-fd-muted-foreground max-md:px-5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link className="swb-text-link" href={localize(lang, '/docs')}>{copy.docs}</Link>
          <Link className="swb-text-link" href={localize(lang, '/about')}>{copy.about}</Link>
          <a className="swb-text-link" href="mailto:hello@swb.one">hello@swb.one</a>
        </div>
        <div data-footer-bar className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <a className="swb-text-link" href={`${repository}/blob/${releaseBranch}/LICENSE`}>{copy.license}</a>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <ThemeSwitch className="swb-theme-toggle" />
            <LanguageSelect className="size-9 text-fd-muted-foreground"><Languages aria-hidden="true" /></LanguageSelect>
            <FooterVersionControl lang={lang} versions={versions} />
            <a className="swb-text-link" href={repository}>GitHub</a>
          </div>
        </div>
      </SiteContainer>
      <FooterWordmark />
    </footer>
  );
}
