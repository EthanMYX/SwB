'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { HERO_CELLS, HERO_SLOTS, flipTile, heroStart, settleTile, type HeroPair, type HeroState } from '@/lib/hero-cycle';
import { heroAgents, heroMarks, type HeroApp } from '@/lib/live';

const FLIP_MS = 900;
const CELL_MS = [420, 980];
const SLOT_MS = [2200, 3400];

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
    let onScreen = true;
    let running = false;
    let slot = 0;

    const later = (ms: number, run: () => void) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        run();
      }, ms * slow);
      timers.add(timer);
    };
    const between = ([low, high]: number[]) => low + Math.random() * (high - low);
    const commit = (next: HeroState<HeroApp>) => {
      current.current = next;
      setState(next);
    };
    const flip = (index: number) => {
      const next = flipTile(current.current, index, heroMarks, heroAgents);
      if (!next) return;
      commit(next);
      later(FLIP_MS, () => commit(settleTile(current.current, index)));
    };
    const cellStep = () => {
      flip(HERO_SLOTS + Math.floor(Math.random() * HERO_CELLS));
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
      if (current.current.tiles.some(({ prev }) => prev)) commit({ ...current.current, tiles: current.current.tiles.map(({ kind }) => ({ kind })) });
    };
    const sync = () => {
      const run = onScreen && !document.hidden && !reduced.matches;
      if (!run) return stop();
      if (running) return;
      running = true;
      later(between(CELL_MS), cellStep);
      later(between(SLOT_MS), slotStep);
    };
    const flipEvent = (event: Event) => {
      if (running) flip((event as CustomEvent<number>).detail);
    };
    window.addEventListener('swb-hero-flip', flipEvent);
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
      window.removeEventListener('swb-hero-flip', flipEvent);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, []);

  return <Motion.Provider value={state}>{children}</Motion.Provider>;
}
