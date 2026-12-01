'use client';

import { usePathname } from 'fumadocs-core/framework';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { HEADER_SPRING, HEADER_STAGGER } from '@/lib/hero-timing';
import { BRAND_B_X as B_X, BRAND_W_X as W_X, glyph, slowFactor, Spring, W_CENTER, W_JOIN, W_OUTLINE, X_HEIGHT } from '@/lib/www-spring';

const BASE = 1640;
const HALF = W_CENTER - Math.min(...W_OUTLINE.map(([x]) => x)), SPAN = Math.max(...W_OUTLINE.map(([x]) => x)) - Math.min(...W_OUTLINE.map(([x]) => x));
const WIDTH = B_X + glyph.B.adv, CX = W_X + W_CENTER, HOLD = .5;
const springs = [new Spring(0, ...HEADER_SPRING), new Spring(0, ...HEADER_SPRING)];
const state = { booted: false, loading: false, hover: false, focus: false, rise: 0, timer: 0, steps: [] as number[], want: 0 };

function shape(scales: number[]) {
  const mid = BASE - X_HEIGHT / 2, f = (n: number) => n.toFixed(1);
  let cx = CX, d = 'M' + W_OUTLINE.map(([x, y]) => f(CX + x - W_CENTER) + ' ' + f(BASE - y)).join('L') + 'Z';
  for (const s of scales.map((x) => Math.max(0, x))) {
    const at = cx + W_JOIN - HALF * (1 - s);
    if (s > .005) d += 'M' + W_OUTLINE.map(([x, y]) => f(at + (x - W_CENTER) * s) + ' ' + f(mid - (y - X_HEIGHT / 2) * s)).join('L') + 'Z';
    cx += Math.max(0, SPAN * s - SPAN + W_JOIN);
  }
  return { d, shift: cx - CX };
}

export function BrandWord() {
  const svg = useRef<SVGSVGElement>(null);
  const path = usePathname();
  const api = useRef<{ settle: () => void }>(null);

  useLayoutEffect(() => {
    const root = svg.current!;
    const row = root.querySelector<SVGPathElement>('[data-w]')!;
    const b = root.querySelector<SVGPathElement>('[data-b]')!;
    const link = root.closest('a');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0;

    const settled = () => springs.every((s) => s.settled) && !state.steps.length;
    const draw = () => {
      const { d, shift } = shape(springs.map((s) => s.x));
      row.setAttribute('d', d);
      const tint = Math.max(0, Math.min(1, Math.max(...springs.map((s) => s.x))));
      row.style.fill = tint > 0 ? 'color-mix(in oklab, var(--swb-www) ' + (tint * 100).toFixed(1) + '%, currentColor)' : '';
      b.setAttribute('transform', 'translate(' + (B_X + shift) + ' ' + BASE + ') scale(1 -1)');
      root.dataset.www = springs.some((s) => s.t > 0) || !settled() ? 'out' : 'rest';
    };
    const tick = (time: number) => {
      const dt = last ? Math.min(.05, (time - last) / 1000) / slowFactor() : 0;
      last = time;
      springs.forEach((s) => s.step(dt));
      draw();
      if (settled()) { springs.forEach((s) => s.snap()); draw(); frame = 0; return; }
      frame = requestAnimationFrame(tick);
    };
    const aim = (want: number) => {
      state.steps.forEach(clearTimeout);
      const order = want ? springs : [...springs].reverse();
      state.want = want;
      order[0].t = want;
      state.steps = order.slice(1).map((s, i) => {
        const id = window.setTimeout(() => {
          s.t = want;
          state.steps = state.steps.filter((x) => x !== id);
          kick();
        }, (i + 1) * HEADER_STAGGER * slowFactor() * 1000);
        return id;
      });
      kick();
    };
    const kick = () => { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } };
    const settle = () => {
      clearTimeout(state.timer);
      if (reduced.matches) { state.steps.forEach(clearTimeout); state.steps = []; state.want = 0; springs.forEach((s) => s.snap(0)); draw(); return; }
      const want = state.loading || state.hover || state.focus ? 1 : 0;
      if (want === state.want) return;
      if (want) {
        state.rise = performance.now();
        return aim(1);
      }
      const wait = HOLD * slowFactor() * 1000 - (performance.now() - state.rise);
      if (wait > 0) { state.timer = window.setTimeout(settle, wait); return; }
      aim(0);
    };
    api.current = { settle };

    const finish = () => { state.loading = false; settle(); };
    const start = () => { state.loading = true; settle(); clearTimeout(watchdog); watchdog = window.setTimeout(finish, 8000); };
    let watchdog = 0;
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      start();
    };
    const enter = (event: PointerEvent) => { if (event.pointerType === 'mouse') { state.hover = true; settle(); } };
    const leave = (event: PointerEvent) => { if (event.pointerType === 'mouse') { state.hover = false; settle(); } };
    const focus = () => { state.focus = !!link?.matches(':focus-visible'); settle(); };
    const blur = () => { state.focus = false; settle(); };
    const hide = () => {
      if (!document.hidden) return;
      cancelAnimationFrame(frame);
      frame = 0;
      state.steps.forEach(clearTimeout);
      state.steps = [];
      springs.forEach((s) => s.snap(state.want));
      draw();
    };

    document.addEventListener('click', click, true);
    addEventListener('popstate', start);
    document.addEventListener('visibilitychange', hide);
    link?.addEventListener('pointerenter', enter);
    link?.addEventListener('pointerleave', leave);
    link?.addEventListener('focus', focus);
    link?.addEventListener('blur', blur);
    draw();
    if (!state.booted) {
      state.booted = true;
      start();
      if (document.readyState === 'complete') finish();
      else addEventListener('load', finish, { once: true });
    } else {
      state.hover = !!link?.matches(':hover');
      kick();
      settle();
    }
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(watchdog);
      document.removeEventListener('click', click, true);
      removeEventListener('popstate', start);
      removeEventListener('load', finish);
      document.removeEventListener('visibilitychange', hide);
      link?.removeEventListener('pointerenter', enter);
      link?.removeEventListener('pointerleave', leave);
      link?.removeEventListener('focus', focus);
      link?.removeEventListener('blur', blur);
    };
  }, []);

  useEffect(() => {
    if (!state.loading) return;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => { state.loading = false; api.current?.settle(); }));
    return () => cancelAnimationFrame(frame);
  }, [path]);

  const { d } = shape([0, 0]);
  return (
    <svg ref={svg} className="swb-brand-word" data-brand-word data-www="rest" viewBox={'0 0 ' + WIDTH + ' 2048'} aria-hidden="true">
      <path d={glyph.S.d} transform={'translate(0 ' + BASE + ') scale(1 -1)'} />
      <path data-w d={d} />
      <path data-b d={glyph.B.d} transform={'translate(' + B_X + ' ' + BASE + ') scale(1 -1)'} />
    </svg>
  );
}
