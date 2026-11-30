'use client';

import { usePathname } from 'fumadocs-core/framework';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { glyph, slowFactor, Spring, W_CENTER, W_JOIN, wRow } from '@/lib/www-spring';

const TRACK = -51, BASE = 1640;
const S_X = 0, W_X = glyph.S.adv + TRACK, B_X = W_X + 1709 + TRACK, WIDTH = B_X + glyph.B.adv;
const CX = W_X + W_CENTER, EXTRA = 2 * W_JOIN, HOLD = .5;
const spring = new Spring(0, .55, .7);
const state = { booted: false, loading: false, hover: false, focus: false, rise: 0, timer: 0 };

function shape(extra: number) {
  const reach = Math.max(0, extra), centers: number[] = [];
  for (let k = 0; k <= Math.ceil(reach / W_JOIN); k++) centers.push(CX + k * W_JOIN);
  return { d: wRow(centers, 1, 1, BASE), right: W_X + 1709 + reach };
}

export function BrandWord() {
  const svg = useRef<SVGSVGElement>(null);
  const path = usePathname();
  const api = useRef<{ settle: () => void }>(null);

  useLayoutEffect(() => {
    const root = svg.current!;
    const [base, tint] = [...root.querySelectorAll<SVGPathElement>('[data-w]')];
    const clip = root.querySelector<SVGRectElement>('[data-clip]')!;
    const b = root.querySelector<SVGPathElement>('[data-b]')!;
    const link = root.closest('a');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0;

    const draw = () => {
      const extra = spring.x * EXTRA, { d, right } = shape(extra);
      base.setAttribute('d', d);
      tint.setAttribute('d', d);
      tint.style.opacity = String(Math.max(0, Math.min(1, spring.x)));
      clip.setAttribute('width', String(right));
      b.setAttribute('transform', 'translate(' + (B_X + Math.max(0, extra)) + ' ' + BASE + ') scale(1 -1)');
      root.dataset.www = spring.t > 0 || !spring.settled ? 'out' : 'rest';
    };
    const tick = (time: number) => {
      const dt = last ? Math.min(.05, (time - last) / 1000) / slowFactor() : 0;
      last = time;
      spring.step(dt);
      draw();
      if (spring.settled) { spring.snap(); draw(); frame = 0; return; }
      frame = requestAnimationFrame(tick);
    };
    const kick = () => { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } };
    const settle = () => {
      clearTimeout(state.timer);
      if (reduced.matches) { spring.snap(0); draw(); return; }
      const want = state.loading || state.hover || state.focus ? 1 : 0;
      if (want === spring.t) return;
      if (want) {
        state.rise = performance.now();
        spring.t = 1;
        return kick();
      }
      const wait = HOLD * slowFactor() * 1000 - (performance.now() - state.rise);
      if (wait > 0) { state.timer = window.setTimeout(settle, wait); return; }
      spring.t = 0;
      kick();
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
    const hide = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; spring.snap(); draw(); } };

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

  const { d } = shape(0);
  return (
    <svg ref={svg} className="swb-brand-word" data-brand-word data-www="rest" viewBox={'0 0 ' + WIDTH + ' 2048'} aria-hidden="true">
      <defs><clipPath id="swb-brand-clip"><rect data-clip x="0" y="0" width={shape(0).right} height="2048" /></clipPath></defs>
      <path d={glyph.S.d} transform={'translate(' + S_X + ' ' + BASE + ') scale(1 -1)'} />
      <g clipPath="url(#swb-brand-clip)">
        <path data-w d={d} />
        <path data-w d={d} className="swb-www" style={{ opacity: 0 }} />
      </g>
      <path data-b d={glyph.B.d} transform={'translate(' + B_X + ' ' + BASE + ') scale(1 -1)'} />
    </svg>
  );
}
