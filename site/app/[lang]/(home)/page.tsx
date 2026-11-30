import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { ThemeSwitch } from 'fumadocs-ui/layouts/shared/slots/theme-switch';
import { Plug } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { AgentExchange } from '@/components/agent-exchange';
import { DeployCommand, DeployCommandTabs } from '@/components/deploy-command';
import { DeployProviders, DeployTile } from '@/components/deploy-providers';
import { GitHubMark } from '@/components/github-mark';
import { HeroMotion } from '@/components/hero-motion';
import { HeroTitle } from '@/components/hero-title';
import { CopyInstall } from '@/components/landing-controls';
import { MarkTile } from '@/components/mark-tile';
import { SiteContainer } from '@/components/site-container';
import { HeroDither } from '@/components/hero-dither';
import { SwitchboardHero } from '@/components/switchboard-hero';
import { isLocale, localize } from '@/lib/i18n';
import { heroCopy, landingCopy, usageMarks } from '@/lib/landing-copy';
import { pageMetadata } from '@/lib/metadata';
import { getStartedHref } from '@/lib/setup';
import { tagline } from '@/lib/tagline';
import { releaseBranch, repository } from '@/lib/urls';

export const dynamicParams = false;

const sectionTitle = 'font-display text-3xl font-extrabold tracking-tight sm:text-4xl';
const swbRelease = '1.1.0';
const localCommands = [
  { id: 'uvx', command: `uvx swb-one==${swbRelease} up` },
  { id: 'pipx', command: `pipx install swb-one==${swbRelease}\nswb up` },
] as const;
const compose = `git clone -b ${releaseBranch} \\
${repository}.git
cd SwB
mkdir -p data
SWB_UID="$(id -u)" docker compose up`;

export async function generateMetadata({ params }: PageProps<'/[lang]'>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return pageMetadata(lang, '/', 'SwB', tagline[lang]);
}

function DeployOption({ heading, children, secondary }: { heading: string; children: ReactNode; secondary: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2 min-[900px]:row-span-3 min-[900px]:grid-rows-subgrid" data-deploy-option>
      <h3 className="text-base font-semibold">{heading}</h3>
      <div className="grid min-w-0" data-deploy-primary>{children}</div>
      <div className="grid min-w-0 content-start gap-2" data-deploy-secondary>{secondary}</div>
    </div>
  );
}

export default async function Landing({ params }: PageProps<'/[lang]'>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const copy = landingCopy[lang];
  const deploy = copy.deployment;
  const copyLabels = { copy: copy.copy, copied: copy.copied };
  const license = `${repository}/blob/${releaseBranch}/LICENSE`;
  const deployGuide = localize(lang, '/docs/deploy');

  return (
    <>
      <HomeLayout nav={{ enabled: false }}>
        <SiteContainer>
          <HeroMotion initial={{ a: 'claude', b: 'chatgpt' }}>
            <section className="swb-hero-grid relative isolate" aria-labelledby="landing-heading">
              <HeroDither />
              <div className="swb-hero-copy">
                <HeroTitle lang={lang} {...heroCopy[lang]} />
              </div>
              <SwitchboardHero label={copy.boardAlt} lang={lang} />
              <div className="swb-hero-controls">
                <div className="flex items-stretch gap-2" data-hero-actions>
                  <Link className="swb-button swb-button-primary" href={getStartedHref(lang)} prefetch={false}>
                    <Plug aria-hidden="true" />{copy.setupWithAgent}
                  </Link>
                  <a className="swb-button swb-button-outline" href={repository}>
                    <GitHubMark />GitHub
                  </a>
                </div>
                <CopyInstall lang={lang} />
                <p className="text-xs text-fd-muted-foreground" data-hero-license>
                  <a className="hover:text-fd-foreground hover:underline hover:underline-offset-4" href={license}>{copy.openSource}</a>
                </p>
              </div>
            </section>
          </HeroMotion>
          <section className="py-12 sm:py-16" data-landing-section aria-labelledby="landing-demos">
            <h2 id="landing-demos" className={sectionTitle}>{copy.positioning.title}</h2>
            <AgentExchange lang={lang} />
          </section>
          <section className="border-t py-12 sm:py-16" data-landing-section aria-labelledby="landing-deploy">
            <h2 id="landing-deploy" className={sectionTitle}>{deploy.title}</h2>
            <div className="mt-6 grid gap-6 min-[900px]:grid-cols-3 min-[900px]:gap-x-4 min-[900px]:gap-y-2 lg:gap-x-6" data-deploy-grid>
              <DeployOption heading={deploy.local}
                secondary={
                  <>
                    <DeployTile href={`${deployGuide}#cloudflare-tunnel`} mark="cloudflare" name="Cloudflare Tunnel" plan={deploy.freePlan} tunnel />
                    <DeployTile href={localize(lang, '/docs/install')} name={deploy.localGuide} />
                  </>
                }>
                <DeployCommandTabs tabs={localCommands} labels={copyLabels} />
              </DeployOption>
              <DeployOption heading={deploy.server}
                secondary={<DeployTile href={`${deployGuide}#docker-compose`} name={deploy.serverGuide} />}>
                <DeployCommand labels={copyLabels}>{compose}</DeployCommand>
              </DeployOption>
              <DeployOption heading={deploy.cloud}
                secondary={<DeployTile href={deployGuide} name={deploy.cloudGuide} />}>
                <DeployProviders lang={lang} landing />
              </DeployOption>
            </div>
          </section>
          <section className="border-t py-12 sm:py-16" data-landing-section aria-labelledby="landing-usage">
            <h2 id="landing-usage" className={sectionTitle}>{copy.usage.title}</h2>
            <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {copy.usage.examples.map((text, index) => (
                <div className="grid content-start gap-3 rounded-lg border bg-fd-card p-4" key={text}>
                  <div className="flex gap-1.5">
                    {usageMarks[index].map((mark) => <MarkTile key={mark} kind={mark} className="swb-win-avatar" />)}
                  </div>
                  <p className="text-sm leading-6">{text}</p>
                </div>
              ))}
            </div>
          </section>
        </SiteContainer>
      </HomeLayout>
      <footer data-site-footer className="border-t">
        <SiteContainer className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-fd-muted-foreground">
            <Link className="swb-text-link" href={localize(lang, '/docs')}>{copy.docs}</Link>
            <a className="swb-text-link" href={repository}>GitHub</a>
            <Link className="swb-text-link" href={localize(lang, '/about')}>{copy.about}</Link>
            <a className="swb-text-link" href={license}>{copy.license}</a>
            <a className="swb-text-link" href="mailto:hello@swb.one">hello@swb.one</a>
          </div>
          <ThemeSwitch className="swb-theme-toggle" />
        </SiteContainer>
      </footer>
    </>
  );
}
