'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { HERO_CELLS, HERO_SLOTS, flipTile, heroStart, settleTile, type HeroPair, type HeroState } from '@/lib/hero-cycle';
import { heroAgents, heroMarks, type HeroApp } from '@/lib/live';

const FLIP_MS = 900;
const CELL_MS = [420, 980];
const SLOT_MS = [2200, 3400];
const SETTLE_MS = 1000;
const COOLDOWN_MS = 3000;
const MAX_FLIPS = 5;

const Motion = createContext<HeroState<HeroApp> | null>(null);

export const flipHeadline = (slot: 0 | 1) => window.dispatchEvent(new CustomEvent<number>('swb-hero-flip', { detail: slot }));

export function useHeroMotion() {
  const state = useContext(Motion);
  if (!state) throw new Error('Hero motion is missing');
  return state;
}

export function HeroMotion({ initial, children }: { initial: HeroPair<HeroApp>; children: ReactNode }) {
  const [state, setState] = useState(() => heroStart(heroMarks, initial));
  const current = useRef(state);
  current.current = state;

  useEffect(() => {
    const hero = document.querySelector<HTMLElement>('.swb-hero-grid');
    if (!hero) return;
    const slow = Math.max(1, Number(new URLSearchParams(location.search).get('slow')) || 1);
    hero.style.setProperty('--swb-flip', FLIP_MS * slow + 'ms');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set<number>();
    const settles = new Set<number>();
    const started: number[] = [];
    const rect = hero.getBoundingClientRect();
    let onScreen = rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    let running = false;
    let slot = 0;

    const wait = (pool: Set<number>, ms: number, run: () => void) => {
      const timer = window.setTimeout(() => {
        pool.delete(timer);
        run();
      }, ms * slow);
      pool.add(timer);
    };
    const later = (ms: number, run: () => void) => wait(timers, ms, run);
    const between = ([low, high]: number[]) => low + Math.random() * (high - low);
    const commit = (next: HeroState<HeroApp>) => {
      current.current = next;
      setState(next);
    };
    const ready = (index: number) => !current.current.tiles[index].prev && performance.now() - (started[index] ?? -Infinity) >= COOLDOWN_MS * slow;
    const flip = (index: number) => {
      if (!ready(index) || current.current.tiles.filter(({ prev }) => prev).length >= MAX_FLIPS) return;
      const next = flipTile(current.current, index, heroMarks, heroAgents);
      if (!next) return;
      started[index] = performance.now();
      commit(next);
      wait(settles, FLIP_MS, () => commit(settleTile(current.current, index)));
    };
    const cellStep = () => {
      const open = Array.from({ length: HERO_CELLS }, (_, i) => HERO_SLOTS + i).filter(ready);
      if (open.length) flip(open[Math.floor(Math.random() * open.length)]);
      later(between(CELL_MS), cellStep);
    };
    const slotStep = () => {
      flip(slot);
      slot = 1 - slot;
      later(between(SLOT_MS), slotStep);
    };
    const stop = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
      running = false;
    };
    const sync = () => {
      const run = onScreen && !document.hidden && !reduced.matches;
      if (!run) return stop();
      if (running) return;
      running = true;
      later(SETTLE_MS + between(CELL_MS), cellStep);
      later(SETTLE_MS + between(SLOT_MS), slotStep);
    };
    const flipEvent = (event: Event) => {
      if (running) flip((event as CustomEvent<number>).detail);
    };
    window.addEventListener('swb-hero-flip', flipEvent);
    const watch = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1].isIntersecting;
      sync();
    });
    watch.observe(hero);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    sync();
    return () => {
      stop();
      settles.forEach((timer) => window.clearTimeout(timer));
      watch.disconnect();
      window.removeEventListener('swb-hero-flip', flipEvent);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, []);

  return <Motion.Provider value={state}>{children}</Motion.Provider>;
}
