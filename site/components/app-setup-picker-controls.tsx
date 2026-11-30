'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { appChoices, appGroups, groupLabels } from '@/lib/app-groups';
import { localize, type Locale } from '@/lib/i18n';
import { combineSetupPrompts } from '@/lib/setup-picker';
import type { setupPickerCopy } from '@/lib/setup-picker-copy';
import { personalizeSwb } from '@/lib/urls';
import { ConnectMark } from './app-mark';
import { AppPicker } from './app-picker';
import { useSwbAddress } from './swb-address-provider';

const guideLabels = {
  en: 'Setup guides',
  de: 'Einrichtungsanleitungen',
  es: 'Guías de configuración',
  fr: 'Guides de configuration',
  ja: 'セットアップガイド',
  ko: '설정 가이드',
  'zh-Hans': '设置指南',
  'zh-Hant': '設定指南',
} satisfies Record<Locale, string>;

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
  const preview = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const { address } = useSwbAddress();
  const prompt = personalizeSwb(combineSetupPrompts(sources, selection, appChoices), address);
  const chosen = appChoices.filter(({ id }) => selection.includes(id));

  useEffect(() => {
    const ids = new URLSearchParams(window.location.search).get('agents')?.split(',') ?? [];
    const known = new Set<string>(appChoices.map(({ id }) => id));
    setSelection(ids.map((id) => aliases.get(id) ?? id).filter((id, index, all) => known.has(id) && all.indexOf(id) === index));
  }, []);

  return (
    <div data-app-setup-picker className="not-prose min-w-0 space-y-5">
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
      <div>
        <textarea ref={preview} aria-label={labels.prompt} lang={prompt ? 'en' : undefined}
          placeholder={labels.prompt} value={prompt} readOnly
          className="block h-52 w-full field-sizing-fixed resize-none overflow-y-auto rounded-md border bg-fd-background px-3 py-2 font-mono text-[13px] leading-relaxed sm:h-60" />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" disabled={!prompt} className="swb-button swb-button-outline disabled:opacity-50"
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
            {labels.copy}
          </button>
          <span className="sr-only" role="status">
            {status === 'copied' ? labels.copied : status === 'error' ? labels.copyError : ''}
          </span>
          {chosen.length > 0 && (
            <nav aria-label={guideLabels[lang]} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-app-guides>
              <span className="font-semibold">{guideLabels[lang]}</span>
              {chosen.map(({ id, name }) => (
                <a key={id} className="swb-text-link" href={localize(lang, `/docs/setup/${id}`)}>{name}</a>
              ))}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
