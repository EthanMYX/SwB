'use client';

import type { CSSProperties } from 'react';
import { heroApps } from '@/lib/live';
import { useHeroMotion } from './hero-motion';
import { HeroMark } from './switchboard-hero';

type Props = { lead: string; talks: string; realtime: string; sub: string; without: string[]; fit: number };

export function HeroTitle({ lead, talks, realtime, sub, without, fit }: Props) {
  const { pair } = useHeroMotion();
  const name = (kind: string) => heroApps.find((app) => app.kind === kind)!.label;
  return (
    <>
      <p className="swb-hero-lead">{lead}</p>
      <h1 id="landing-heading" className="swb-hero-headline" style={{ '--swb-fit': fit } as CSSProperties} aria-label={`${name(pair.a)} ${talks} ${name(pair.b)} ${realtime}`}>
        <span className="swb-headline-line">
          <span key={pair.a} className="swb-headline-slot" data-hero-slot="a"><HeroMark kind={pair.a} className="swb-headline-mark" /></span>
          <span>{talks}</span>
          <span key={pair.b} className="swb-headline-slot" data-hero-slot="b"><HeroMark kind={pair.b} className="swb-headline-mark" /></span>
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
