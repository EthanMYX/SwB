'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { HERO_CELLS, HERO_SLOTS, flipTile, heroStart, settleTile, type HeroPair, type HeroState } from '@/lib/hero-cycle';
import { heroAgents, heroMarks, type HeroApp } from '@/lib/live';
import { ROSETTE_CELL_MS as CELL_MS, ROSETTE_FLIP_MS as FLIP_MS } from '@/lib/hero-timing';
import { showMarks } from '@/lib/swb-cycle';

const SETTLE_MS = 1000;
const COOLDOWN_MS = 3000;
const MAX_FLIPS = 5;

const Motion = createContext<HeroState<HeroApp> | null>(null);

export const setHeadline = (pair: readonly HeroApp[]) => window.dispatchEvent(new CustomEvent<readonly HeroApp[]>('swb-hero-pair', { detail: pair }));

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
      showMarks('hero', next.tiles.slice(HERO_SLOTS).flatMap(({ kind, prev }) => prev ? [kind, prev] : [kind]));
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
    };
    const pairEvent = (event: Event) => {
      const pair = (event as CustomEvent<readonly HeroApp[]>).detail;
      const freed = current.current.tiles.slice(0, HERO_SLOTS).map(({ kind }) => kind).filter((kind) => !pair.includes(kind));
      const moved: number[] = [];
      const tiles = current.current.tiles.map((tile, i) => {
        if (i < HERO_SLOTS) return { kind: pair[i] };
        if (!pair.includes(tile.kind) || !freed.length) return tile;
        moved.push(i);
        started[i] = performance.now();
        return { kind: freed.shift()!, prev: tile.kind };
      });
      commit({ ...current.current, tiles });
      moved.forEach((index) => wait(settles, FLIP_MS, () => commit(settleTile(current.current, index))));
    };
    window.addEventListener('swb-hero-pair', pairEvent);
    showMarks('hero', current.current.tiles.slice(HERO_SLOTS).map(({ kind }) => kind));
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
      window.removeEventListener('swb-hero-pair', pairEvent);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, []);

  return <Motion.Provider value={state}>{children}</Motion.Provider>;
}
