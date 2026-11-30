'use client';

import type { CSSProperties } from 'react';
import { localize, type Locale } from '@/lib/i18n';
import { heroLabel } from '@/lib/live';
import { useHeroMotion } from './hero-motion';
import { AwwwbLoop } from './awwwb-loop';

type Props = { lang: Locale; lead: string; talks: string; realtime: string; sub: string; without: string[]; fit: number };

export function HeroTitle({ lang, lead, talks, realtime, sub, without, fit }: Props) {
  const { tiles: [a, b] } = useHeroMotion();
  return (
    <>
      <p className="swb-hero-lead">{lead}</p>
      <h1 id="landing-heading" className="swb-hero-headline" style={{ '--swb-fit': fit } as CSSProperties} aria-label={`${heroLabel(a.kind)} ${talks} ${heroLabel(b.kind)} ${realtime}`}>
        <span className="swb-headline-line"><AwwwbLoop a={a.kind} b={b.kind} talks={talks} prefix={localize(lang, '')} line={realtime} /></span>
        <span className="swb-headline-line">{realtime}</span>
      </h1>
      <p className="swb-hero-sub">
        <span>{sub.split(/(?<=[,，。])\s*/).flatMap((part, i, parts) => [parts[i - 1]?.endsWith(',') ? ' ' : '', <span key={part} className="inline-block max-w-full text-balance">{part}</span>])}</span>
        {without.map((line) => <span key={line}>{line}</span>)}
      </p>
    </>
  );
}
