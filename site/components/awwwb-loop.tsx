'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { heroAgents, heroHref, heroLabel, type HeroApp } from '@/lib/live';
import { busyMarks, onBeat, showMarks } from '@/lib/swb-cycle';
import { glyph, slowFactor, Spring, UNITS, W_CENTER, W_OUTLINE, W_STEP, W_TAIL, X_HEIGHT } from '@/lib/www-spring';
import { setHeadline } from './hero-motion';
import { HeroMark } from './switchboard-hero';

type Pair = [HeroApp, HeroApp];
const EDGE = .29, TUCK = .22, MID = 2;

function wGlyph(cx: number, baseline: number, unit: number) {
  return 'M' + W_OUTLINE.map(([x, y]) => (cx + (x - W_CENTER) * unit).toFixed(2) + ' ' + (baseline - y * unit).toFixed(2)).join('L') + 'Z';
}

function nextPair(previous: readonly string[]): Pair {
  const busy = new Set([...busyMarks('loop'), ...previous]);
  const pool = heroAgents.filter((kind) => !busy.has(kind));
  const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
  return [pick(), pick()];
}

const bounds = Object.fromEntries((['S', 'B'] as const).map((ch) => {
  const xs = [...glyph[ch].d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
  return [ch, { left: Math.min(...xs), width: Math.max(...xs) - Math.min(...xs) }];
})) as Record<'S' | 'B', { left: number; width: number }>;

function Letter({ ch }: { ch: 'S' | 'B' }) {
  return (
    <svg className="swb-awwwb-letter" viewBox={bounds[ch].left + ' 0 ' + bounds[ch].width + ' ' + UNITS} aria-hidden="true">
      <path d={glyph[ch].d} transform={'translate(0 ' + (UNITS / 2 + X_HEIGHT / 2) + ') scale(1 -1)'} />
    </svg>
  );
}

const LINE_INK: Record<string, number> = { i: .045, e: .025, 'リ': .196, '실': .02, '实': .063, '即': .037 };

export function AwwwbLoop({ a, b, talks, prefix, line }: { a: HeroApp; b: HeroApp; talks: string; prefix: string; line: string }) {
  const stage = useRef<HTMLSpanElement>(null);
  const [pair, setPair] = useState<Pair>([a, b]);
  const first = useRef<Pair>([a, b]);

  useEffect(() => {
    const root = stage.current!;
    const [cardA, cardB] = [...root.querySelectorAll<HTMLElement>('[data-card]')];
    const spring = root.querySelector<SVGPathElement>('[data-spring]')!;
    const words = root.querySelector<HTMLElement>('[data-talks]')!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const row = Array.from({ length: 2 * MID + 1 }, (_, i) => new Spring(i === MID ? 1 : 0, .42, .42));
    const order = row.flatMap((_, i) => i ? [MID + Math.ceil(i / 2) * (i % 2 ? 1 : -1)] : []).filter((i) => i >= 0 && i < row.length);
    const angleA = new Spring(0, .7, .62), angleB = new Spring(0, .7, .62);
    const size = new Spring(1, .5, .8), squeeze = new Spring(0, .5, .75);
    const springs = [...row, angleA, angleB, size, squeeze];
    let mid = 0, midTo = 0;
    let frame = 0, last = 0, visible = false, armed = false, current: string[] = first.current;
    let queue: { at: number; run: () => void }[] = [];
    const now = () => performance.now() / 1000;
    const at = (delay: number, run: () => void) => queue.push({ at: now() + delay * slowFactor(), run });
    const due = () => {
      const t = now(), ready = queue.filter((item) => item.at <= t);
      queue = queue.filter((item) => item.at > t);
      ready.forEach((item) => item.run());
    };

    let open = false, fit = 1, indent = 0;
    const count = /^(ja|ko|zh)/.test(document.documentElement.lang) ? 2 : 3;
    const metrics = () => {
      const style = getComputedStyle(root), font = parseFloat(style.fontSize);
      const head = document.querySelector('.swb-hero-headline'), headStyle = head ? getComputedStyle(head) : null;
      const em = (name: string, fallback: number) => {
        const value = headStyle?.getPropertyValue(name).trim() ?? '';
        return value.endsWith('em') ? parseFloat(value) : fallback;
      };
      return { font, u: font / UNITS, mark: em('--swb-headline-mark', 1.08) * font, gap: em('--swb-headline-gap', .14) * font };
    };
    const retarget = () => {
      fit = 1;
      size.snap(fit);
      const line = root.closest('.swb-hero-headline')?.querySelectorAll<HTMLElement>('.swb-headline-line')[1];
      const context = document.createElement('canvas').getContext('2d');
      if (!line?.textContent || !context) return;
      const style = getComputedStyle(line);
      context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      indent = line.getBoundingClientRect().left - root.getBoundingClientRect().left - context.measureText(line.textContent.trim()[0]).actualBoundingBoxLeft;
    };
    const grow = (want: number) => {
      order.forEach((i, rank) => {
        const on = rank < want - 1;
        if ((row[i].t === 1) === on) return;
        const delay = on ? rank * .07 : (order.length - rank) * .05;
        at(delay, () => { row[i].t = on ? 1 : 0; });
      });
    };
    const draw = () => {
      const { font, u, mark } = metrics(), k = size.x, us = u * k;
      const cy = root.clientHeight / 2, base = cy + X_HEIGHT * us / 2;
      const left = getComputedStyle(root).getPropertyValue('--swb-justify').trim() === 'flex-start';
      const widths = row.map((s) => Math.max(0, s.x) * W_STEP);
      const total = widths.reduce((sum, w) => sum + w, 0) + W_TAIL;
      const phrase = (words.offsetWidth / 2 + metrics().gap + mark / 2) * k;
      const wide = (ch: 'S' | 'B') => bounds[ch].width / UNITS * font;
      const turn = (angle: number) => Math.min(1, Math.abs(angle) / 180);
      const reach = (face: number, tuck: number) => {
        const tied = total / 2 * us + tuck * k;
        return Math.min(tied + (phrase - tied) * squeeze.x, root.clientWidth / 2 - face * k / 2);
      };
      const spot = (angle: number, ch: 'S' | 'B') => {
        const t = turn(angle), from = reach(wide(ch), EDGE * font);
        return from + (reach(mark, (.5 - TUCK) * mark) - from) * t;
      };
      const t = turn(angleA.x), fromX = reach(wide('S'), EDGE * font) + wide('S') * k / 2 + indent;
      const outer = fromX + (reach(mark, (.5 - TUCK) * mark) + mark * k / 2 - fromX) * t;
      const cx = left ? outer : root.clientWidth / 2;
      let x = cx - total / 2 * us, path = '';
      row.forEach((s, i) => {
        const scale = Math.max(0, s.x);
        if (scale > .01) path += wGlyph(x + widths[i] / 2 * us + W_TAIL / 2 * us * scale, base - X_HEIGHT * us * (1 - scale) / 2, scale * us);
        x += widths[i] * us;
      });
      spring.setAttribute('d', path);
      const edge = Math.cos(Math.PI * (mid < .5 ? 2 * mid * mid : 1 - 2 * (1 - mid) * (1 - mid)));
      spring.style.opacity = mid < .5 ? '1' : '0';
      spring.style.transform = 'scale(1,' + Math.max(.06, edge) + ')';
      const place = (card: HTMLElement, x: number, angle: number, ch: 'S' | 'B') => {
        const flat = Math.abs(angle) < 90, w = flat ? wide(ch) : mark, h = flat ? font : mark;
        card.style.width = w + 'px';
        card.style.height = h + 'px';
        card.style.transform = 'translate(' + (x - w / 2) + 'px,' + (cy - h / 2) + 'px) scale(' + k + ') perspective(' + 5 * h + 'px) rotateY(' + angle + 'deg)';
      };
      place(cardA, cx - spot(angleA.x, 'S'), angleA.x, 'S');
      place(cardB, cx + spot(angleB.x, 'B'), -angleB.x, 'B');
      words.style.opacity = mid < .5 ? '0' : '1';
      words.style.left = (mid < .5 ? root.clientWidth / 2 : cx) + 'px';
      root.dataset.ready = '';
      words.style.transform = 'translate(-50%,-50%) scale(' + k + ',' + k * Math.max(.06, -edge) + ')';
    };

    const beats = {
      open: () => {
        open = true;
        grow(count);
        at(.07 * count + .9, () => { angleA.t = 180; at(.08, () => { angleB.t = 180; }); });
      },
      talks: () => { midTo = 1; squeeze.t = 1; },
      www: () => { midTo = 0; squeeze.t = 0; },
      close: () => {
        angleA.t = 0; at(.08, () => { angleB.t = 0; });
        at(.8, () => { open = false; grow(1); });
      },
      pick: () => {
        if (!armed) return;
        root.dataset.phase = 'rest';
        armed = false;
        const next = nextPair(current);
        current = next;
        showMarks('loop', next);
        setPair(next);
        setHeadline(next);
      },
    };

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min(.05, (time - last) / 1000) / slowFactor() : 0;
      last = time;
      due();
      springs.forEach((s) => s.step(dt));
      mid = midTo > mid ? Math.min(midTo, mid + dt / .26) : Math.max(midTo, mid - dt / .26);
      draw();
    };
    const live = () => visible && !document.hidden && !reduced.matches;
    const sync = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (!live()) return rest();
      frame = requestAnimationFrame(tick);
    };
    const rest = () => {
      queue = []; open = false; armed = false;
      root.dataset.phase = 'rest';
      row.forEach((s, i) => s.snap(i === MID ? 1 : 0));
      for (const [s, x] of [[angleA, 0], [angleB, 0], [squeeze, 0]] as const) s.snap(x);
      mid = midTo = 0;
      size.snap(fit);
      draw();
    };
    const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    watch.observe(root);
    const resize = new ResizeObserver(() => { retarget(); draw(); });
    document.fonts.ready.then(() => { retarget(); draw(); });
    resize.observe(root);
    document.addEventListener('visibilitychange', sync);
    const motion = () => { rest(); sync(); };
    reduced.addEventListener('change', motion);
    showMarks('loop', current);
    rest();
    const off = onBeat((beat) => {
      if (!live()) return;
      if (beat === 'open') armed = true;
      if (!armed) return;
      root.dataset.phase = beat;
      beats[beat]();
    });
    return () => {
      off(); cancelAnimationFrame(frame); watch.disconnect(); resize.disconnect();
      document.removeEventListener('visibilitychange', sync); reduced.removeEventListener('change', motion);
      showMarks('loop', []);
    };
  }, []);

  const reach = (W_STEP + W_TAIL) / UNITS / 2 + EDGE;
  const place = (offset: number, width: number) => ({ left: 'calc(var(--swb-awwwb-c) + ' + offset.toFixed(4) + 'em)', width: width.toFixed(4) + 'em' });
  return (
    <span ref={stage} className="swb-awwwb" data-awwwb style={{ '--swb-awwwb-left': (reach + bounds.S.width / UNITS / 2 + (LINE_INK[line.trim()[0]] ?? 0)).toFixed(4) + 'em' } as CSSProperties}>
      <span className="swb-awwwb-rest" aria-hidden="true">
        <span style={place(-reach, bounds.S.width / UNITS)}><Letter ch="S" /></span>
        <svg className="swb-awwwb-restw" style={place(0, 1)} viewBox={(W_CENTER - UNITS / 2) + ' 0 ' + UNITS + ' ' + UNITS}>
          <path d={'M' + W_OUTLINE.map(([x, y]) => x + ' ' + (UNITS / 2 + X_HEIGHT / 2 - y)).join('L') + 'Z'} />
        </svg>
        <span style={place(reach, bounds.B.width / UNITS)}><Letter ch="B" /></span>
      </span>
      <span className="swb-awwwb-sizer" aria-hidden="true"><span /><span>{talks}</span><span /></span>
      <svg className="swb-awwwb-ink" aria-hidden="true"><path data-spring /></svg>
      <span className="swb-awwwb-talks" data-talks aria-hidden="true">{talks}</span>
      {(['S', 'B'] as const).map((ch, i) => (
        <Link key={ch} href={heroHref(prefix, pair[i])} prefetch={false} className="swb-awwwb-card" data-card={ch} data-hero-slot={i ? 'b' : 'a'} aria-label={heroLabel(pair[i])}>
          <span className="swb-awwwb-face" aria-hidden="true"><Letter ch={ch} /></span>
          <span className="swb-awwwb-face swb-awwwb-back" data-mark={pair[i]} aria-hidden="true"><HeroMark kind={pair[i]} /></span>
        </Link>
      ))}
    </span>
  );
}
