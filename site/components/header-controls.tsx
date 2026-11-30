'use client';

import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from 'fumadocs-ui/components/ui/popover';
import { useI18n } from 'fumadocs-ui/contexts/i18n';
import { ChevronDown } from 'lucide-react';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import type { Locale } from '@/lib/i18n';

export const headerIconButton = 'grid size-9 shrink-0 place-items-center rounded-md p-1.5 text-fd-muted-foreground transition-colors duration-100 hover:bg-fd-muted hover:text-fd-foreground data-[state=open]:bg-fd-accent max-md:size-11 max-md:p-2.5 max-md:[&>svg]:size-5!';
export const headerDesktopControlPadding = 'lg:ps-1.75 lg:pe-1.25';
export const headerVersionButton = `col-start-2 row-start-1 text-sm font-medium tabular-nums max-md:hidden md:w-auto ${headerDesktopControlPadding}`;

export function HeaderVersionLabel({ version }: { version: string }) {
  const width = 43 + Math.max(0, version.length - 3) * 9;
  return (
    <span className="flex items-center gap-1 md:w-(--swb-version-label-width) md:justify-center lg:w-[calc(var(--swb-version-label-width)+7px)] lg:justify-end"
      style={{ '--swb-version-label-width': `${width}px` } as CSSProperties}>
      <span>{version}</span>
      <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
    </span>
  );
}

export function HeaderControl({ className = '', ...props }: ComponentProps<typeof PopoverTrigger>) {
  return <PopoverTrigger type="button" className={`${headerIconButton} ${className}`} {...props} />;
}

export function HeaderPopover({ className = '', ...props }: ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent align="end" collisionPadding={20}
      className={`max-w-[calc(100vw-2.5rem)] bg-fd-popover motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none ${className}`} {...props} />
  );
}

export const sheetItem = 'flex min-h-14 flex-col items-center justify-center gap-1 rounded-md px-1 py-2 text-xs font-medium text-fd-muted-foreground transition-colors duration-100 hover:bg-fd-muted hover:text-fd-foreground data-[state=open]:bg-fd-accent [&>svg]:size-5 [&>svg]:shrink-0';

export const sheetLabels = {
  en: { version: 'Version', language: 'Language', address: 'Address' },
  'zh-Hans': { version: '版本', language: '语言', address: '地址' },
  'zh-Hant': { version: '版本', language: '語言', address: '網址' },
  es: { version: 'Versión', language: 'Idioma', address: 'Dirección' },
  fr: { version: 'Version', language: 'Langue', address: 'Adresse' },
  de: { version: 'Version', language: 'Sprache', address: 'Adresse' },
  ko: { version: '버전', language: '언어', address: '주소' },
  ja: { version: 'バージョン', language: '言語', address: 'アドレス' },
} satisfies Record<Locale, { version: string; language: string; address: string }>;

export function LanguageMenu({ className = '', sheet = false, children, ...props }: ComponentProps<'button'> & { sheet?: boolean; children: ReactNode }) {
  const { locales = [], locale, onChange } = useI18n();
  return (
    <Popover>
      <PopoverTrigger type="button" className={sheet ? className : `${headerIconButton} ${className}`} aria-label={sheet ? undefined : sheetLabels[locale as Locale]?.language} {...props}>{children}</PopoverTrigger>
      <HeaderPopover data-swb-language className="flex flex-col gap-0.5 p-1">
        {locales.map((item) => (
          <PopoverClose key={item.locale} lang={item.locale} onClick={() => onChange?.(item.locale)}
            className={`rounded-md px-3 py-1.5 text-start text-sm transition-colors ${item.locale === locale ? 'bg-fd-primary/10 text-fd-primary' : 'text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-accent-foreground'}`}>
            {item.name}
          </PopoverClose>
        ))}
      </HeaderPopover>
    </Popover>
  );
}
