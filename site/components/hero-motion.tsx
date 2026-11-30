'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { heroStart, rotateCells, settleCells, swapPair, type HeroPair, type HeroState } from '@/lib/hero-cycle';
import { heroAgents, heroMarks, type HeroApp } from '@/lib/live';

const PAIR_MS = 4800;
const ROTATE_MS = 2400;
const LIFT_MS = 800;
const LAND_MS = 900;
const LAND_DELAY_MS = 450;
const FADE_MS = 700;
const lift = 'cubic-bezier(.25, .8, .25, 1)';
const settle = 'cubic-bezier(.22, 1, .36, 1)';
const spring = 'linear(0, 0.06 4%, 0.23 9%, 0.5 16%, 0.76 24%, 0.93 32%, 1.02 40%, 1.04 47%, 1.03 55%, 1.01 65%, 0.998 77%, 1)';

const Motion = createContext<HeroState<HeroApp> | null>(null);

export function useHeroMotion() {
  const state = useContext(Motion);
  if (!state) throw new Error('Hero motion is missing');
  return state;
}

const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((node) => node.getClientRects().length);
const center = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

function ghost(hero: HTMLElement, source: Element | null | undefined, rect: DOMRect) {
  if (!source) return;
  const base = hero.getBoundingClientRect();
  const node = source.cloneNode(true) as HTMLElement;
  node.classList.add('swb-ghost');
  node.setAttribute('aria-hidden', 'true');
  Object.assign(node.style, {
    left: rect.left - base.left + 'px', top: rect.top - base.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
  });
  hero.appendChild(node);
  return node;
}

function anchor(hero: HTMLElement, hex: HTMLElement) {
  const copy = hero.querySelector('.swb-hero-copy')!.getBoundingClientRect();
  const line = shown('.swb-headline-line')!.getBoundingClientRect();
  const cells = [...hex.querySelectorAll('.swb-cell')].map((cell) => cell.getBoundingClientRect());
  const left = Math.min(...cells.map(({ left }) => left));
  const top = Math.min(...cells.map(({ top }) => top));
  if (left > copy.right) return { x: (copy.right + left) / 2, y: line.top + line.height / 2, spread: line.height / 3, side: true };
  const box = hex.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: (copy.bottom + top) / 2, spread: 0, side: false };
}

export function HeroMotion({ initial, children }: { initial: HeroPair<HeroApp>; children: ReactNode }) {
  const [state, setState] = useState(() => heroStart(heroMarks, initial));
  const current = useRef(state);
  current.current = state;

  useEffect(() => {
    const hero = document.querySelector<HTMLElement>('.swb-hero-grid');
    if (!hero) return;
    const slow = Math.max(1, Number(new URLSearchParams(location.search).get('slow')) || 1);
    hero.style.setProperty('--swb-fade', FADE_MS * slow + 'ms');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const timers: number[] = [];
    let onScreen = true;
    let lastPair: number[] = [];
    let rotating: number[] = [];

    const commit = (next: HeroState<HeroApp>) => {
      current.current = next;
      flushSync(() => setState(next));
    };
    const pairStep = () => {
      const turn = swapPair(current.current, heroAgents, Math.random, [...lastPair, ...rotating]);
      const hex = shown('.swb-hex');
      if (!turn || !hex) return;
      const face = (i: number) => hex.querySelector<HTMLElement>('[data-cell="' + i + '"] [data-face]');
      const slot = (key: string) => shown('[data-hero-slot="' + key + '"]');
      const point = anchor(hero, hex);
      const before = turn.picked.map((i) => ({ face: face(i)!, rect: face(i)!.getBoundingClientRect() }));
      const slots = ['a', 'b'].map((key) => ({ node: slot(key)!, rect: slot(key)!.getBoundingClientRect() }));
      const rising = before.map(({ face: node, rect }) => ghost(hero, node.firstElementChild, rect));
      const leaving = slots.map(({ node, rect }) => ghost(hero, node.firstElementChild, rect));
      commit(turn.state);
      lastPair = turn.picked;
      const time = (ms: number) => ms * slow;
      const spread = [-point.spread, point.spread];
      rising.forEach((node, k) => {
        const from = center(before[k].rect);
        const shift = 'translate(' + (point.x - from.x) + 'px, ' + (point.y + spread[k] - from.y) + 'px)';
        node?.animate([
          { transform: 'none', opacity: 1, easing: lift },
          { transform: shift + ' scale(.7)', opacity: 1, offset: .78 },
          { transform: shift + ' scale(.45)', opacity: 0 },
        ], { duration: time(LIFT_MS), fill: 'forwards' }).finished.then(() => node.remove(), () => node.remove());
      });
      leaving.forEach((node, k) => {
        node?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }], { duration: time(FADE_MS * .6), delay: time(FADE_MS * .35), fill: 'both', easing: 'ease-in-out' })
          .finished.then(() => node.remove(), () => node.remove());
        slot(['a', 'b'][k])?.animate([{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], { duration: time(FADE_MS * .6), delay: time(FADE_MS * .35), fill: 'backwards', easing: spring });
      });
      turn.picked.forEach((cell, k) => {
        const target = face(cell);
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const to = center(rect);
        const shift = 'translate(' + (point.x - to.x) + 'px, ' + (point.y + spread[k] - to.y) + 'px)';
        const landing = ghost(hero, target.firstElementChild, rect);
        landing?.animate([
          { transform: shift, opacity: 0 },
          { transform: shift, opacity: 1, offset: .2, easing: settle },
          { transform: 'none', opacity: 1 },
        ], { duration: time(LAND_MS), delay: time(LAND_DELAY_MS), fill: 'both' }).finished.then(() => landing.remove(), () => landing.remove());
        landing?.animate([
          { transform: 'scale(.45)' },
          { transform: 'scale(.7)', offset: .2, easing: spring },
          { transform: 'scale(1)' },
        ], { duration: time(LAND_MS), delay: time(LAND_DELAY_MS), fill: 'both', composite: 'add' });
        target.animate([{ opacity: 0 }, { opacity: 0, offset: .97 }, { opacity: 1 }], { duration: time(LAND_DELAY_MS + LAND_MS) });
      });
    };
    const rotateStep = () => {
      const turn = rotateCells(current.current, heroMarks);
      if (!turn) return;
      rotating = turn.picked;
      commit(turn.state);
      timers.push(window.setTimeout(() => {
        rotating = [];
        commit(settleCells(current.current, turn.picked));
      }, FADE_MS * slow));
    };
    const stop = () => {
      timers.splice(0).forEach((timer) => { window.clearInterval(timer); window.clearTimeout(timer); });
      if (rotating.length) commit(settleCells(current.current, rotating));
      rotating = [];
    };
    const sync = () => {
      const run = onScreen && !document.hidden && !reduced.matches;
      if (!run) return stop();
      if (timers.length) return;
      timers.push(window.setInterval(pairStep, PAIR_MS * slow), window.setInterval(rotateStep, ROTATE_MS * slow));
    };
    const watch = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    watch.observe(hero);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    sync();
    return () => {
      stop();
      watch.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, []);

  return <Motion.Provider value={state}>{children}</Motion.Provider>;
}
