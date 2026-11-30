'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { localize, type Locale } from '@/lib/i18n';
import { heroHref, heroLabel } from '@/lib/live';
import { useHeroMotion } from './hero-motion';
import { HeroFaces } from './switchboard-hero';

type Props = { lang: Locale; lead: string; talks: string; realtime: string; sub: string; without: string[]; fit: number };

export function HeroTitle({ lang, lead, talks, realtime, sub, without, fit }: Props) {
  const { tiles: [a, b] } = useHeroMotion();
  return (
    <>
      <p className="swb-hero-lead">{lead}</p>
      <h1 id="landing-heading" className="swb-hero-headline" style={{ '--swb-fit': fit } as CSSProperties} aria-label={`${heroLabel(a.kind)} ${talks} ${heroLabel(b.kind)} ${realtime}`}>
        <span className="swb-headline-line">
          <Link href={heroHref(localize(lang, ''), a.kind)} prefetch={false} className="swb-headline-slot" data-hero-slot="a" aria-label={heroLabel(a.kind)}><HeroFaces cell={a} className="swb-headline-mark" /></Link>
          <span>{talks}</span>
          <Link href={heroHref(localize(lang, ''), b.kind)} prefetch={false} className="swb-headline-slot" data-hero-slot="b" aria-label={heroLabel(b.kind)}><HeroFaces cell={b} className="swb-headline-mark" /></Link>
        </span>
        <span className="swb-headline-line">{realtime}</span>
      </h1>
      <p className="swb-hero-sub">
        <span>{sub.split(/(?<=[,，。])\s*/).flatMap((part, i, parts) => [parts[i - 1]?.endsWith(',') ? ' ' : '', <span key={part} className="inline-block max-w-full text-balance">{part}</span>])}</span>
        {without.map((line) => <span key={line}>{line}</span>)}
      </p>
    </>
  );
}
