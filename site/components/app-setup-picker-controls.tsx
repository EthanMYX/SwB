'use client';

import { Check, Copy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { appChoices, appGroups, groupLabels } from '@/lib/app-groups';
import { localize, type Locale } from '@/lib/i18n';
import { combineSetupPrompts } from '@/lib/setup-picker';
import type { setupPickerCopy } from '@/lib/setup-picker-copy';
import { personalizeSwb } from '@/lib/urls';
import { ConnectMark } from './app-mark';
import { AppPicker } from './app-picker';
import { useSwbAddress } from './swb-address-provider';

const appLabels = {
  en: { guides: 'Setup guides', view: 'Click to view full instructions', all: 'Show all {n} apps', fewer: 'Show fewer apps' },
  de: { guides: 'Einrichtungsanleitungen', view: 'Klicken Sie für die vollständige Anleitung', all: 'Alle {n} Apps anzeigen', fewer: 'Weniger Apps anzeigen' },
  es: { guides: 'Guías de configuración', view: 'Clic para ver las instrucciones completas', all: 'Mostrar las {n} apps', fewer: 'Mostrar menos apps' },
  fr: { guides: 'Guides de configuration', view: 'Cliquez pour voir les instructions complètes', all: 'Afficher les {n} applications', fewer: 'Afficher moins d’applications' },
  ja: { guides: 'セットアップガイド', view: 'クリックして詳しい手順を表示', all: '{n} 個のアプリをすべて表示', fewer: '表示するアプリを減らす' },
  ko: { guides: '설정 가이드', view: '클릭하여 전체 안내 보기', all: '앱 {n}개 모두 보기', fewer: '앱 줄여서 보기' },
  'zh-Hans': { guides: '设置指南', view: '点击查看完整说明', all: '显示全部 {n} 个应用', fewer: '收起应用' },
  'zh-Hant': { guides: '設定指南', view: '點擊查看完整說明', all: '顯示全部 {n} 個應用程式', fewer: '收合應用程式' },
} satisfies Record<Locale, Record<'guides' | 'view' | 'all' | 'fewer', string>>;

const visibleMarks = 8;
const viewClass = 'swb-text-link order-first basis-full text-end text-xs whitespace-nowrap text-fd-muted-foreground min-[1024px]:order-none min-[1024px]:basis-auto';

const aliases = new Map([
  ['chatgpt-dots', 'dots'],
  ['capy', 'capy-captain'],
  ['gemini', 'antigravity-cli'],
  ['gemini-cli', 'antigravity-cli'],
  ['webhook', 'webhooks'],
]);

type Props = {
  lang: Locale;
  labels: (typeof setupPickerCopy)[Locale];
  sources: Record<string, string>;
};

export function AppSetupPickerControls({ lang, labels, sources }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(false);
  const { address } = useSwbAddress();
  const prompt = personalizeSwb(combineSetupPrompts(sources, selection, appChoices), address);
  const chosen = appChoices.filter(({ id }) => selection.includes(id));

  useEffect(() => {
    const ids = new URLSearchParams(window.location.search).get('agents')?.split(',') ?? [];
    const known = new Set<string>(appChoices.map(({ id }) => id));
    const picked = ids.map((id) => aliases.get(id) ?? id).filter((id, index, all) => known.has(id) && all.indexOf(id) === index);
    setSelection(picked);
    if (picked.length) root.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);

  return (
    <div ref={root} data-app-setup-picker className="not-prose min-w-0 scroll-mt-20 space-y-5">
      {Object.entries(appGroups).map(([group, entries], index) => (
        <section key={group} aria-labelledby={`start-group-${group}`}>
          <h3 id={`start-group-${group}`} className="mb-2 font-semibold">{groupLabels[lang][index]}</h3>
          <AppPicker mode="checkbox" label={groupLabels[lang][index]} apps={entries.map(([name, id, mark]) => ({ id, name, mark }))}
            mark={(mark) => <ConnectMark mark={mark} />} tileClassName="gap-1! px-1! text-[.8125rem]!"
            selected={selection} onChange={(id, checked) => {
              setSelection((previous) => checked ? [...previous, id] : previous.filter((choice) => choice !== id));
              setStatus('idle');
              if (preview.current) preview.current.scrollTop = 0;
            }} />
        </section>
      ))}
      <div className="rounded-lg border bg-fd-background p-3 focus-within:outline-2 focus-within:outline-fd-ring">
        <textarea ref={preview} aria-label={labels.prompt} lang={prompt ? 'en' : undefined}
          placeholder={labels.prompt} value={prompt} readOnly
          className={`block w-full resize-none overflow-y-auto bg-transparent p-0 font-mono text-[13px] leading-relaxed outline-none ${full ? 'field-sizing-content h-auto' : 'h-52 field-sizing-fixed sm:h-60'}`} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 border-t pt-3" data-app-actions>
          <button type="button" disabled={!prompt} aria-label={labels.copy} title={labels.copy}
            className="swb-button swb-button-outline shrink-0 disabled:opacity-50 max-[480px]:px-2.5"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt);
                setStatus('copied');
              } catch {
                preview.current?.select();
                setStatus('error');
              }
            }}>
            {status === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span className="max-[480px]:sr-only">{labels.copy}</span>
          </button>
          <span className="sr-only" role="status">
            {status === 'copied' ? labels.copied : status === 'error' ? labels.copyError : ''}
          </span>
          {chosen.length > 0 && (
            <div className="flex min-w-0 items-center justify-end gap-3 max-[1023px]:contents">
              {chosen.length === 1 ? (
                <a href={localize(lang, `/docs/setup/${chosen[0].id}`)} data-app-view className={viewClass}>{appLabels[lang].view}</a>
              ) : (
                <button type="button" data-app-view aria-expanded={full} className={viewClass} onClick={() => setFull((value) => !value)}>
                  {appLabels[lang].view}
                </button>
              )}
              <nav aria-label={appLabels[lang].guides} data-app-guides
                className={`flex min-w-0 justify-end gap-1 ${expanded ? 'flex-wrap' : ''}`}>
              {(expanded ? chosen : chosen.slice(0, visibleMarks)).map(({ id, name, mark }) => (
                <a key={id} href={localize(lang, `/docs/setup/${id}`)} aria-label={name} title={name}
                  className="flex size-6 shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring">
                  <ConnectMark mark={mark} size="size-6!" />
                </a>
              ))}
              {chosen.length > visibleMarks && (
                <button type="button" data-app-more aria-expanded={expanded}
                  aria-label={expanded ? appLabels[lang].fewer : appLabels[lang].all.replace('{n}', String(chosen.length))}
                  title={expanded ? appLabels[lang].fewer : appLabels[lang].all.replace('{n}', String(chosen.length))}
                  className="flex size-6 shrink-0 items-center justify-center rounded-full border bg-fd-muted text-[11px] font-semibold leading-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
                  onClick={() => setExpanded((value) => !value)}>
                  {expanded ? <X className="size-3" aria-hidden="true" /> : `+${chosen.length - visibleMarks}`}
                </button>
              )}
              </nav>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
