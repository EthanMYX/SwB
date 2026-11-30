'use client';

import { useEffect, useRef } from 'react';
import { glyph, slowFactor, Spring, W_CENTER, wRow } from '@/lib/www-spring';

const COUNT = 9, TRACK = -51, ADV = 1709, BASE = 1640, CROP = 150;
const W0 = glyph.S.adv + TRACK, STEP = ADV + TRACK, B0 = W0 + COUNT * STEP;
const WIDTH = B0 + glyph.B.adv;
const single = wRow([W_CENTER], 1, 1, BASE);

export function FooterWordmark() {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const root = svg.current!;
    const ws = [...root.querySelectorAll<SVGPathElement>('[data-w]')];
    const b = root.querySelector<SVGPathElement>('[data-b]')!;
    const row = root.querySelector<SVGGElement>('[data-row]')!;
    const springs = ws.map(() => new Spring(1, .42, .32));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0, hot = -1, armed = false;

    const draw = () => {
      let x = W0;
      springs.forEach((s, i) => {
        ws[i].setAttribute('transform', 'translate(' + x + ' 0) scale(' + s.x + ' 1)');
        x += STEP * s.x;
      });
      row.setAttribute('transform', 'translate(' + (B0 - x) / 2 + ' 0)');
      b.setAttribute('transform', 'translate(' + x + ' ' + BASE + ') scale(1 -1)');
    };
    const tick = (time: number) => {
      const dt = last ? Math.min(.05, (time - last) / 1000) / slowFactor() : 0;
      last = time;
      springs.forEach((s) => s.step(dt));
      draw();
      if (springs.every((s) => s.settled)) { springs.forEach((s) => s.snap()); draw(); frame = 0; return; }
      frame = requestAnimationFrame(tick);
    };
    const kick = () => { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } };
    const pluck = (index: number) => {
      if (index === hot) return;
      const from = hot;
      hot = index;
      ws.forEach((w, i) => w.classList.toggle('swb-www', i === index));
      springs.forEach((s, i) => {
        const gap = index < 0 ? 99 : Math.abs(i - index);
        s.t = gap === 0 ? 1.28 : gap === 1 ? .9 : 1;
        if (gap > 0 && gap < 5) s.v += (from < 0 ? .6 : 1.4) * Math.pow(-.62, gap);
      });
      kick();
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const box = root.getBoundingClientRect();
      const unit = ((event.clientX - box.left) / box.width) * WIDTH;
      let x = W0, index = -1;
      springs.forEach((s, i) => { if (unit >= x && unit < x + STEP * s.x) index = i; x += STEP * s.x; });
      pluck(index);
    };
    const leave = () => pluck(-1);
    const arm = (on: boolean) => {
      if (on === armed) return;
      armed = on;
      const method = on ? 'addEventListener' : 'removeEventListener';
      root[method]('pointermove', move as EventListener);
      root[method]('pointerleave', leave);
      if (!on) { pluck(-1); cancelAnimationFrame(frame); frame = 0; springs.forEach((s) => s.snap(1)); draw(); }
    };
    const watch = new IntersectionObserver(([entry]) => arm(entry.isIntersecting && !reduced.matches));
    watch.observe(root);
    const motion = () => arm(!reduced.matches && root.getClientRects().length > 0);
    reduced.addEventListener('change', motion);
    draw();
    return () => { arm(false); watch.disconnect(); reduced.removeEventListener('change', motion); };
  }, []);

  return (
    <div className="swb-footer-word" data-footer-word aria-hidden="true">
      <svg ref={svg} viewBox={'0 ' + (BASE - 1490 - 40) + ' ' + WIDTH + ' ' + (1490 + 40 - CROP)} preserveAspectRatio="xMidYMin meet"><g data-row>
        <path d={glyph.S.d} transform={'translate(0 ' + BASE + ') scale(1 -1)'} />
        {Array.from({ length: COUNT }, (_, i) => <path key={i} data-w d={single} transform={'translate(' + (W0 + i * STEP) + ' 0)'} />)}
        <path data-b d={glyph.B.d} transform={'translate(' + B0 + ' ' + BASE + ') scale(1 -1)'} />
      </g></svg>
    </div>
  );
}
