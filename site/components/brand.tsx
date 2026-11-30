import type { CSSProperties } from 'react';
import { BRAND_REACH } from '@/lib/www-spring';
import { BrandWord } from './brand-word';

export function Brand({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight" style={{ width: 'calc(2.125rem + ' + BRAND_REACH.toFixed(4) + 'em)' } as CSSProperties}>
      <img className="swb-mark size-7" src="/swb.svg" width={28} height={28} alt="" />
      <span className="relative inline-flex"><BrandWord /><span className="sr-only">{name}</span></span>
    </span>
  );
}
