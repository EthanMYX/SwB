'use client';

import { Popover, PopoverContent, PopoverTrigger } from 'fumadocs-ui/components/ui/popover';
import { Link as LinkIcon } from 'lucide-react';
import { createContext, use, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { getStartedCopy } from '@/lib/get-started-copy';
import type { Locale } from '@/lib/i18n';
import styles from './page-actions.module.css';
import { addressLabels } from './swb-address-control';
import { SwbAddressField } from './swb-address-field';
import { useSwbAddress } from './swb-address-provider';

const setLabels = {
  en: 'Set your address',
  'zh-Hans': '设置你的地址',
  'zh-Hant': '設定你的網址',
  es: 'Define tu dirección',
  fr: 'Définir votre adresse',
  de: 'Adresse festlegen',
  ko: '내 주소 설정',
  ja: 'アドレスを設定',
} satisfies Record<Locale, string>;

const noteLabels = {
  en: 'This page works best with your SwB address.',
  'zh-Hans': '这个页面配合你的 SwB 地址使用效果最好。',
  'zh-Hant': '這個頁面搭配你的 SwB 網址使用效果最好。',
  es: 'Esta página funciona mejor con tu dirección de SwB.',
  fr: 'Cette page fonctionne mieux avec votre adresse SwB.',
  de: 'Diese Seite funktioniert am besten mit Ihrer SwB-Adresse.',
  ko: '이 페이지는 SwB 주소를 설정하면 가장 잘 동작합니다.',
  ja: 'このページは、SwB のアドレスを設定すると最も使いやすくなります。',
} satisfies Record<Locale, string>;

const OpenContext = createContext<[boolean, (open: boolean) => void]>([false, () => {}]);

export function SetAddressScope({ children }: { children: ReactNode }) {
  const state = useState(false);
  return <OpenContext value={state}>{children}</OpenContext>;
}

function AddressPopover({ lang, open, onOpenChange, className, inline }: {
  lang: Locale; open: boolean; onOpenChange: (open: boolean) => void; className: string; inline?: boolean;
}) {
  const { saveAddress } = useSwbAddress();
  const copy = getStartedCopy[lang];
  const trigger = useRef<HTMLButtonElement>(null);
  const [column, setColumn] = useState<{ boundary: Element; left: number; right: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const page = open ? trigger.current?.closest('#nd-page') : null;
    if (!page) return;
    const style = getComputedStyle(page);
    const left = parseFloat(style.paddingLeft);
    const right = parseFloat(style.paddingRight);
    setColumn({ boundary: page, left, right, width: page.clientWidth - left - right });
  }, [open]);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger ref={trigger} type="button" className={className} data-set-address={inline ? 'inline' : ''}>{inline && <LinkIcon aria-hidden="true" />}{setLabels[lang]}</PopoverTrigger>
      <PopoverContent align="start" collisionBoundary={column?.boundary} collisionPadding={column ? { left: column.left, right: column.right } : 0}
        style={{ '--swb-address-column': column ? column.width + 'px' : '100vw' } as CSSProperties}
        className="w-(--swb-address-column) max-w-(--swb-address-column) min-w-0 p-1 sm:w-80 sm:p-2" data-address-popover aria-label={copy.address}>
        <SwbAddressField label={copy.address} error={copy.addressError}
          popover={{ labels: addressLabels[lang], clear: () => saveAddress(null), copy: null }} />
      </PopoverContent>
    </Popover>
  );
}

export function SetAddressControl({ lang }: { lang: Locale }) {
  const [open, setOpen] = use(OpenContext);
  return <AddressPopover lang={lang} open={open} onOpenChange={setOpen} className={styles.button} />;
}

export function SetAddressButton({ lang }: { lang: Locale }) {
  const [open, setOpen] = use(OpenContext);
  return (
    <div className="not-prose my-4">
      <AddressPopover lang={lang} open={open} onOpenChange={setOpen} className="swb-button swb-button-outline" inline />
    </div>
  );
}

export function AddressNote({ lang }: { lang: Locale }) {
  const { address } = useSwbAddress();
  const [, setOpen] = use(OpenContext);
  useLayoutEffect(() => {
    if (!address) delete document.documentElement.dataset.swbAddress;
  }, [address]);
  if (address) return null;
  return (
    <p data-address-note className="mt-5 text-sm text-fd-muted-foreground">
      {noteLabels[lang]}{' '}
      <a className="whitespace-nowrap underline underline-offset-4 hover:text-fd-foreground" href="#" onClick={(event) => {
        event.preventDefault();
        document.querySelector('[data-set-address="inline"]')?.scrollIntoView({ block: 'center' });
        setOpen(true);
      }}>{setLabels[lang]}</a>
    </p>
  );
}
