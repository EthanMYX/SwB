'use client';

import type { CSSProperties } from 'react';
import { heroApps } from '@/lib/live';
import { useHeroMotion } from './hero-motion';
import { HeroFaces } from './switchboard-hero';

type Props = { lead: string; talks: string; realtime: string; sub: string; without: string[]; fit: number };

export function HeroTitle({ lead, talks, realtime, sub, without, fit }: Props) {
  const { tiles: [a, b] } = useHeroMotion();
  const name = (kind: string) => heroApps.find((app) => app.kind === kind)!.label;
  return (
    <>
      <p className="swb-hero-lead">{lead}</p>
      <h1 id="landing-heading" className="swb-hero-headline" style={{ '--swb-fit': fit } as CSSProperties} aria-label={`${name(a.kind)} ${talks} ${name(b.kind)} ${realtime}`}>
        <span className="swb-headline-line">
          <span className="swb-headline-slot" data-hero-slot="a"><HeroFaces cell={a} className="swb-headline-mark" /></span>
          <span>{talks}</span>
          <span className="swb-headline-slot" data-hero-slot="b"><HeroFaces cell={b} className="swb-headline-mark" /></span>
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
