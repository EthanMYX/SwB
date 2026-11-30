import { ThemeSwitch } from 'fumadocs-ui/layouts/shared/slots/theme-switch';
import Link from 'next/link';
import { footerCopy } from '@/lib/footer-copy';
import { localize, type Locale } from '@/lib/i18n';
import { landingCopy } from '@/lib/landing-copy';
import { headerLinks } from '@/lib/layout.shared';
import { releaseBranch, repository } from '@/lib/urls';
import { FooterWordmark } from './footer-wordmark';
import { SiteContainer } from './site-container';

export function SiteFooter({ lang }: { lang: Locale }) {
  const copy = footerCopy[lang], about = landingCopy[lang].about;
  const connect = headerLinks(lang).find(({ id }) => id === 'setup')!;
  const file = (name: string) => `${repository}/blob/${releaseBranch}/${name}`;
  const groups = [
    { title: copy.product, links: [
      { text: copy.getStarted, href: localize(lang, '/docs/get-started') },
      { text: connect.text, href: connect.href },
      { text: copy.deploy, href: localize(lang, '/docs/deploy') },
      { text: copy.faq, href: localize(lang, '/docs/faq') },
    ] },
    { title: copy.project, links: [
      { text: 'GitHub', href: repository },
      { text: copy.releases, href: `${repository}/releases` },
      { text: copy.changelog, href: file('CHANGELOG.md') },
      { text: copy.issue, href: `${repository}/issues/new?template=bug_report.yml` },
      { text: copy.contributing, href: file('CONTRIBUTING.md') },
      { text: copy.security, href: file('SECURITY.md') },
    ] },
    { title: about, links: [
      { text: about, href: localize(lang, '/about') },
      { text: 'X @zhehanz', href: 'https://x.com/zhehanz' },
      { text: 'hello@swb.one', href: 'mailto:hello@swb.one' },
    ] },
  ];
  return (
    <footer data-site-footer className="pt-12">
      <SiteContainer className="grid gap-10 pt-10 text-sm max-md:px-5">
        <nav className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 sm:max-w-2xl">
          {groups.map(({ title, links }) => (
            <div key={title} data-footer-group className="grid content-start gap-2.5">
              <h2 className="font-medium text-fd-foreground">{title}</h2>
              {links.map(({ text, href }) => href.startsWith('/')
                ? <Link key={href} className="swb-text-link w-fit text-fd-muted-foreground" href={href}>{text}</Link>
                : <a key={href} className="swb-text-link w-fit text-fd-muted-foreground" href={href}>{text}</a>)}
            </div>
          ))}
        </nav>
        <div data-footer-bar className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-fd-muted-foreground">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{copy.copyright}</span>
            <a className="swb-text-link" href={file('LICENSE')}>{copy.license}</a>
          </p>
          <ThemeSwitch className="swb-theme-toggle" />
        </div>
      </SiteContainer>
      <FooterWordmark />
    </footer>
  );
}
