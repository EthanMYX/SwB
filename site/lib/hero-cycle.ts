export type HeroPair<T extends string = string> = { a: T; b: T };
export type HeroCell<T extends string = string> = { kind: T; prev?: T };
export type HeroState<T extends string = string> = { pair: HeroPair<T>; cells: HeroCell<T>[]; shown: Record<string, number>; tick: number };

export const HERO_CELLS = 25;

export function heroStart<T extends string>(marks: readonly T[], pair: HeroPair<T>, size = HERO_CELLS): HeroState<T> {
  const cells = marks.filter((kind) => kind !== pair.a && kind !== pair.b).slice(0, size).map((kind) => ({ kind }));
  const shown = Object.fromEntries([pair.a, pair.b, ...cells.map(({ kind }) => kind)].map((kind) => [kind, 0]));
  return { pair, cells, shown, tick: 0 };
}

const settled = <T extends string>(state: HeroState<T>) => state.cells.flatMap(({ prev }, i) => prev ? [] : [i]);

export function swapPair<T extends string>(state: HeroState<T>, agents: readonly T[], random = Math.random, avoid: number[] = []) {
  const free = settled(state).filter((i) => !avoid.includes(i) && agents.includes(state.cells[i].kind));
  if (free.length < 2) return;
  const first = free.splice(Math.floor(random() * free.length), 1)[0];
  const second = free[Math.floor(random() * free.length)];
  const cells = state.cells.map((cell, i) => i === first ? { kind: state.pair.a } : i === second ? { kind: state.pair.b } : cell);
  return { picked: [first, second], state: { ...state, pair: { a: state.cells[first].kind, b: state.cells[second].kind }, cells } };
}

export function rotateCells<T extends string>(state: HeroState<T>, marks: readonly T[], random = Math.random) {
  const showing = new Set([state.pair.a, state.pair.b, ...state.cells.flatMap(({ kind, prev }) => prev ? [kind, prev] : [kind])]);
  const age = (kind: T) => state.shown[kind] ?? -1;
  const pool = marks.filter((kind) => !showing.has(kind)).sort((x, y) => age(x) - age(y));
  const free = settled(state).sort((x, y) => age(state.cells[x].kind) - age(state.cells[y].kind));
  const count = Math.min(pool.length, free.length, random() < .5 ? 1 : 2);
  if (!count) return;
  const tick = state.tick + 1;
  const picked = free.slice(0, count);
  const cells = state.cells.map((cell, i) => {
    const at = picked.indexOf(i);
    return at < 0 ? cell : { kind: pool[at], prev: cell.kind };
  });
  const shown = { ...state.shown, ...Object.fromEntries(pool.slice(0, count).map((kind) => [kind, tick])) };
  return { picked, state: { ...state, cells, shown, tick } };
}

export function settleCells<T extends string>(state: HeroState<T>, picked: number[]): HeroState<T> {
  return { ...state, cells: state.cells.map((cell, i) => picked.includes(i) ? { kind: cell.kind } : cell) };
}
