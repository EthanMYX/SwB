'use client';

import { Popover, PopoverContent, PopoverTrigger } from 'fumadocs-ui/components/ui/popover';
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

export function SetAddressControl({ lang }: { lang: Locale }) {
  const { saveAddress } = useSwbAddress();
  const copy = getStartedCopy[lang];
  return (
    <Popover>
      <PopoverTrigger type="button" className={styles.button} data-set-address>{setLabels[lang]}</PopoverTrigger>
      <PopoverContent className="w-[calc(100vw-2.5rem)] p-1 sm:w-80 sm:p-2" aria-label={copy.address}>
        <SwbAddressField label={copy.address} error={copy.addressError}
          popover={{ labels: addressLabels[lang], clear: () => saveAddress(null), copy: null }} />
      </PopoverContent>
    </Popover>
  );
}
