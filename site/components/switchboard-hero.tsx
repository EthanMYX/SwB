'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Terminal } from 'lucide-react';
import capy from '../../src/switchboard/slack/avatars/capy.png';
import type { Locale } from '@/lib/i18n';
import { heroApps, type HeroApp } from '@/lib/live';
import { getStartedHref, setup, type SetupMark } from '@/lib/setup';
import { useHeroMotion } from './hero-motion';
import { MarkTile } from './mark-tile';

const order: HeroApp[] = [
  'slack', 'amp', 'codex', 'discord', 'herdr', 'antigravity', 'orca', 'telegram', 'matrix', 'dots', 'github', 'rex', 'grok',
  'imessage', 'paseo', 'claude-code', 'wechat', 'muse', 'conductor', 'lark', 'capy', 'webhook', 'grok-bot', 'mcp', 'openclaw',
  'claude', 'chatgpt',
];

export function HeroMark({ kind, className = '' }: { kind: HeroApp; className?: string }) {
  if (kind === 'capy') {
    return <span className={`swb-mark-tile swb-mark-avatar ${className}`} aria-hidden="true"><img src={capy.src} alt="" /></span>;
  }
  if (kind === 'mcp') {
    return <span className={`swb-mark-tile ${className}`} aria-hidden="true"><Terminal className="swb-mark-glyph [stroke-width:2.5]" /></span>;
  }
  return <MarkTile kind={kind} className={className} />;
}

function Node({ kind, lang, style, className = '' }: { kind: HeroApp; lang: Locale; style?: CSSProperties; className?: string }) {
  return (
    <Link href={getStartedHref(lang, kind in setup ? [kind as SetupMark] : [])} prefetch={false} className={`swb-cell ${className}`} style={style}
      aria-label={heroApps.find((app) => app.kind === kind)!.label}>
      <HeroMark kind={kind} />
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
    ...Array.from({ length: count - 1 }, (_, k) => at(outer, (k + 1) * step)),
  ];
  const w = Math.max(...cells.map(({ x }) => Math.abs(x))) + mark / 2, h = Math.max(...cells.map(({ y }) => Math.abs(y))) + mark / 2;
  return { cells, hub, w, h };
}

function HexBoard({ marks, lang, layout }: { marks: HeroApp[]; lang: Locale; layout: 'wide' | 'tall' }) {
  const [mark, gap] = layout === 'wide' ? [76, 14] : [36, 10];
  const { cells, hub, w, h } = rosette(mark, gap, layout === 'wide' ? Math.PI : -Math.PI / 2);
  return (
    <div className="swb-hex" style={{ width: 2 * w, height: 2 * h, '--cell-mark': `${mark}px`, '--cell-hub': `${hub}px` } as CSSProperties}>
      <Hub />
      {marks.map((kind, i) => <Node key={kind} kind={kind} lang={lang} style={{ left: `calc(50% + ${cells[i].x.toFixed(2)}px)`, top: `calc(50% + ${cells[i].y.toFixed(2)}px)` }} />)}
    </div>
  );
}

export function SwitchboardHero({ label, lang }: { label: string; lang: Locale }) {
  const { initial } = useHeroMotion();
  const marks = order.filter((kind) => kind !== initial.a && kind !== initial.b);
  return (
    <figure className="swb-hero" aria-label={label}>
      <div className="hidden sm:contents"><HexBoard marks={marks} lang={lang} layout="wide" /></div>
      <div className="contents sm:hidden"><HexBoard marks={marks} lang={lang} layout="tall" /></div>
    </figure>
  );
}
