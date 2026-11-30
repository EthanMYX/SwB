'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Terminal } from 'lucide-react';
import capy from '../../src/switchboard/slack/avatars/capy.png';
import type { Locale } from '@/lib/i18n';
import { HERO_SLOTS, type HeroCell } from '@/lib/hero-cycle';
import { heroApps, type HeroApp } from '@/lib/live';
import { getStartedHref, setup, type SetupMark } from '@/lib/setup';
import { useHeroMotion } from './hero-motion';
import { MarkTile, markTone } from './mark-tile';


export function HeroMark({ kind, className = '' }: { kind: HeroApp; className?: string }) {
  if (kind === 'capy') {
    return <span className={`swb-mark-tile swb-mark-avatar mark-halo ${className}`} data-tone={markTone('slack-avatars/capy.png')} aria-hidden="true"><img src={capy.src} alt="" /></span>;
  }
  if (kind === 'mcp') {
    return <span className={`swb-mark-tile ${className}`} aria-hidden="true"><Terminal className="swb-mark-glyph [stroke-width:2.5]" /></span>;
  }
  return <MarkTile kind={kind} className={className} />;
}

export function HeroFaces({ cell: { kind, prev }, className }: { cell: HeroCell<HeroApp>; className?: string }) {
  return (
    <>
      {prev && <span key={'out-' + prev} className="swb-cell-face swb-cell-out" data-mark={prev}><HeroMark kind={prev} className={className} /></span>}
      <span key={kind} className={prev ? 'swb-cell-face swb-cell-in' : 'swb-cell-face'} data-mark={kind} data-face><HeroMark kind={kind} className={className} /></span>
    </>
  );
}

function Node({ cell, index, lang, style }: { cell: HeroCell<HeroApp>; index: number; lang: Locale; style: CSSProperties }) {
  const { kind } = cell;
  return (
    <Link href={getStartedHref(lang, kind in setup ? [kind as SetupMark] : [])} prefetch={false} className="swb-cell" data-cell={index} style={style}
      aria-label={heroApps.find((app) => app.kind === kind)!.label}>
      <HeroFaces cell={cell} />
    </Link>
  );
}

function Hub({ style }: { style?: CSSProperties }) {
  return <img className="swb-cell-hub" src="/avatars/swb.png" alt="" style={style} />;
}

function rosette(mark: number, gap: number, turn: number) {
  const count = 13, pitch = mark + gap, step = 2 * Math.PI / count;
  const inner = pitch / (2 * Math.sin(step / 2)), hub = 2 * (inner - mark / 2 - gap);
  const c = Math.cos(step / 2), outer = inner * c + Math.sqrt(inner * inner * c * c - inner * inner + pitch * pitch);
  const at = (radius: number, angle: number) => ({ x: radius * Math.cos(turn + angle), y: radius * Math.sin(turn + angle) });
  const cells = [
    ...Array.from({ length: count }, (_, k) => at(inner, step / 2 + k * step)),
    ...Array.from({ length: count }, (_, k) => at(outer, k * step)),
  ];
  const xs = cells.map(({ x }) => x), ys = cells.map(({ y }) => y);
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const w = (Math.max(...xs) - Math.min(...xs) + mark) / 2, h = (Math.max(...ys) - Math.min(...ys) + mark) / 2;
  return { cells: cells.map(({ x, y }) => ({ x: x - mid.x, y: y - mid.y })), hub, mid, w, h };
}

function HexBoard({ marks, lang, layout }: { marks: HeroCell<HeroApp>[]; lang: Locale; layout: 'wide' | 'tall' }) {
  const [mark, gap] = layout === 'wide' ? [76, 14] : [36, 10];
  const { cells, hub, mid, w, h } = rosette(mark, gap, layout === 'wide' ? Math.PI : -Math.PI / 2);
  return (
    <div className="swb-hex" style={{ width: 2 * w, height: 2 * h, '--cell-mark': `${mark}px`, '--cell-hub': `${hub}px` } as CSSProperties}>
      <Hub style={{ left: `calc(50% - ${mid.x.toFixed(2)}px)`, top: `calc(50% - ${mid.y.toFixed(2)}px)` }} />
      {marks.map((cell, i) => <Node key={i} cell={cell} index={i} lang={lang} style={{ left: `calc(50% + ${cells[i].x.toFixed(2)}px)`, top: `calc(50% + ${cells[i].y.toFixed(2)}px)` }} />)}
    </div>
  );
}

export function SwitchboardHero({ label, lang }: { label: string; lang: Locale }) {
  const marks = useHeroMotion().tiles.slice(HERO_SLOTS);
  return (
    <figure className="swb-hero" aria-label={label}>
      <div className="hidden sm:contents"><HexBoard marks={marks} lang={lang} layout="wide" /></div>
      <div className="contents sm:hidden"><HexBoard marks={marks} lang={lang} layout="tall" /></div>
    </figure>
  );
}
