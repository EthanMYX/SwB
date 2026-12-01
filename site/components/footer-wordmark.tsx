'use client';

import { useEffect, useRef } from 'react';
import { glyph, slowFactor, Spring, W_CENTER, W_OUTLINE, W_STEP, W_TAIL, wRow } from '@/lib/www-spring';
import { SiteContainer } from './site-container';

const BASE = 1640, TOP = BASE - 1530, HEIGHT = 1380;
const COUNTS = [5, 7, 9];
const wLeft = Math.min(...W_OUTLINE.map(([x]) => x));
const single = wRow([W_CENTER - wLeft], 1, 1, BASE);

function inkBounds(path: string) {
  let x = 0, left = Infinity, right = -Infinity;
  for (const [, command, coordinates] of path.matchAll(/([MLQ])([^MLQZ]+)/g)) {
    const values = coordinates.trim().split(/\s+/).map(Number);
    const end = values.at(-2)!;
    if (command === 'Q') {
      const control = values[0];
      const t = (x - control) / (x - 2 * control + end);
      if (t > 0 && t < 1) {
        const atT = (1 - t) ** 2 * x + 2 * t * (1 - t) * control + t ** 2 * end;
        left = Math.min(left, atT);
        right = Math.max(right, atT);
      }
    }
    x = end;
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  return { left, right };
}

const sInk = inkBounds(glyph.S.d), bInk = inkBounds(glyph.B.d);
const wStart = sInk.right - sInk.left - 9;

function FooterRow({ count }: { count: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const rowWidth = count * W_STEP + W_TAIL;
  const bStart = wStart + rowWidth + 34 - bInk.left;
  const width = bStart + bInk.right;

  useEffect(() => {
    const root = svg.current!;
    const ws = [...root.querySelectorAll<SVGPathElement>('[data-w]')];
    const springs = ws.map(() => new Spring(1, .42, .32));
    const steps = ws.map((_, i) => i === count - 1 ? W_STEP + W_TAIL : W_STEP);
    const ends = steps.map((_, i) => wStart + (i + 1) * W_STEP + (i === count - 1 ? W_TAIL : 0));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0, hot = -1, slow = 1;

    const draw = () => {
      const weights = springs.map((spring) => Math.max(.3, spring.x));
      const total = weights.reduce((sum, weight, i) => sum + weight * steps[i], 0);
      let x = wStart;
      ws.forEach((w, i) => {
        const scale = weights[i] * rowWidth / total;
        w.setAttribute('transform', `translate(${x} 0) scale(${scale} 1)`);
        x += steps[i] * scale;
        ends[i] = x;
      });
    };
    const tick = (time: number) => {
      const dt = last ? Math.min(.05, (time - last) / 1000) / slow : 0;
      last = time;
      springs.forEach((s) => s.step(dt));
      if (springs.every((s) => s.settled)) {
        springs.forEach((s) => s.snap());
        frame = 0;
      } else {
        frame = requestAnimationFrame(tick);
      }
      draw();
    };
    const pluck = (index: number) => {
      if (index === hot) return;
      const from = hot;
      hot = index;
      ws.forEach((w, i) => w.classList.toggle('swb-www', i === index));
      springs.forEach((s, i) => {
        const gap = Math.abs(i - index);
        s.t = index < 0 ? 1 : gap === 0 ? 1.28 : gap === 1 ? .9 : 1;
        if (index >= 0 && gap > 0 && gap < 5) s.v += (from < 0 ? .6 : 1.4) * Math.pow(-.62, gap);
      });
      if (!frame) {
        last = 0;
        slow = slowFactor();
        frame = requestAnimationFrame(tick);
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || reduced.matches) return;
      const box = root.getBoundingClientRect();
      const x = (event.clientX - box.left) * width / box.width;
      pluck(x < wStart ? -1 : ends.findIndex((end) => x < end));
    };
    const leave = () => pluck(-1);
    const reset = () => {
      if (hot < 0 && !frame) return;
      cancelAnimationFrame(frame);
      frame = 0;
      if (hot >= 0) ws[hot].classList.remove('swb-www');
      hot = -1;
      springs.forEach((s) => s.snap(1));
      draw();
    };
    const motion = () => { if (reduced.matches) reset(); };
    const watch = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!isIntersecting) reset();
    });
    watch.observe(root);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerleave', leave);
    reduced.addEventListener('change', motion);
    return () => {
      reset();
      watch.disconnect();
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerleave', leave);
      reduced.removeEventListener('change', motion);
    };
  }, [count, rowWidth, width]);

  return (
    <div className="swb-footer-word-row" data-count={count}>
      <SiteContainer className="max-md:px-5">
        <svg ref={svg} viewBox={`0 ${TOP} ${width} ${HEIGHT}`} preserveAspectRatio="xMidYMin meet">
          <path data-s d={glyph.S.d} transform={`translate(${-sInk.left} ${BASE}) scale(1 -1)`} />
          {Array.from({ length: count }, (_, i) => <path key={i} data-w d={single} transform={`translate(${wStart + i * W_STEP} 0) scale(1 1)`} />)}
          <path data-b d={glyph.B.d} transform={`translate(${bStart} ${BASE}) scale(1 -1)`} />
        </svg>
      </SiteContainer>
    </div>
  );
}

export function FooterWordmark() {
  return (
    <div className="swb-footer-word" data-footer-word aria-hidden="true">
      {COUNTS.map((count) => <FooterRow key={count} count={count} />)}
    </div>
  );
}
