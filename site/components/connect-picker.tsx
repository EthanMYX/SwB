'use client';

import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { appGroups, groupLabels } from '@/lib/app-groups';
import { localize, type Locale } from '@/lib/i18n';
import { ConnectMark } from './app-mark';
import styles from './app-picker.module.css';

const anotherApp = {
  en: 'Connect another app',
  de: 'Weitere App verbinden',
  es: 'Conectar otra app',
  fr: 'Connecter une autre application',
  ja: 'ほかのアプリを接続する',
  ko: '다른 앱 연결',
  'zh-Hans': '连接其他应用',
  'zh-Hant': '連接其他應用程式',
} satisfies Record<Locale, string>;

const more = {
  en: 'More',
  de: 'Mehr',
  es: 'Más',
  fr: 'Plus',
  ja: 'その他',
  ko: '더 보기',
  'zh-Hans': '更多',
  'zh-Hant': '更多',
} satisfies Record<Locale, string>;

const aliases = new Map([
  ['chatgpt-dots', 'dots'],
  ['capy', 'capy-captain'],
  ['gemini', 'antigravity-cli'],
  ['gemini-cli', 'antigravity-cli'],
]);

export function ConnectPicker({ lang }: { lang: Locale }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const sync = () => {
      const ids = new URLSearchParams(window.location.search).get('agents')?.split(',') ?? [];
      setSelected(new Set(ids.map((id) => aliases.get(id) ?? id)));
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  return (
    <div className="not-prose space-y-5" data-connect-picker>
      {Object.entries(appGroups).map(([group, entries], index) => (
        <section key={group} aria-labelledby={`connect-group-${group}`}>
          <h2 id={`connect-group-${group}`} className="mb-2 font-semibold">{groupLabels[lang][index]}</h2>
          <div className={styles.grid}>
            {entries.map(([name, slug, mark]) => (
              <a key={slug} className={`${styles.tile} gap-1! px-1! text-[.8125rem]!`} data-selected={selected.has(slug) || undefined}
                href={localize(lang, `/docs/setup/${slug}`)}>
                <ConnectMark mark={mark} />
                <span className="min-w-0 whitespace-normal">{name}</span>
              </a>
            ))}
            <a className={`${styles.tile} gap-1! px-1! text-[.8125rem]!`} data-connect-more
              href={localize(lang, '/docs/setup/connect-another-app')} aria-label={anotherApp[lang]}>
              <span className={`swb-mark-tile ${styles.mark} rounded-full!`} aria-hidden="true">
                <Plus className="swb-mark-glyph text-fd-muted-foreground [stroke-width:2.5]" />
              </span>
              <span className="min-w-0 whitespace-normal">{more[lang]}</span>
            </a>
          </div>
        </section>
      ))}
    </div>
  );
}
