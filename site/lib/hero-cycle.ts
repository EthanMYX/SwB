export type HeroPair<T extends string = string> = { a: T; b: T };
export type HeroCell<T extends string = string> = { kind: T; prev?: T };
export type HeroState<T extends string = string> = { tiles: HeroCell<T>[]; shown: Record<string, number>; tick: number };

export const HERO_SLOTS = 2;
export const HERO_CELLS = 25;

export function heroStart<T extends string>(marks: readonly T[], pair: HeroPair<T>, size = HERO_CELLS): HeroState<T> {
  const tiles = [pair.a, pair.b, ...marks.filter((kind) => kind !== pair.a && kind !== pair.b).slice(0, size)].map((kind) => ({ kind }));
  return { tiles, shown: Object.fromEntries(tiles.map(({ kind }) => [kind, 0])), tick: 0 };
}

export const visibleMarks = <T extends string>(state: HeroState<T>) => state.tiles.flatMap(({ kind, prev }) => prev ? [kind, prev] : [kind]);

export function flipTile<T extends string>(state: HeroState<T>, index: number, marks: readonly T[], agents: readonly T[], random = Math.random) {
  const tile = state.tiles[index];
  if (!tile || tile.prev) return;
  const busy = new Set(visibleMarks(state));
  const age = (kind: T) => state.shown[kind] ?? -1;
  const pool = marks.filter((kind) => !busy.has(kind) && (index >= HERO_SLOTS || agents.includes(kind))).sort((x, y) => age(x) - age(y));
  if (!pool.length) return;
  const kind = pool[Math.floor(random() * Math.min(3, pool.length))];
  const tick = state.tick + 1;
  const tiles = state.tiles.map((cell, i) => i === index ? { kind, prev: cell.kind } : cell);
  return { ...state, tiles, shown: { ...state.shown, [kind]: tick }, tick };
}

export function settleTile<T extends string>(state: HeroState<T>, index: number): HeroState<T> {
  return { ...state, tiles: state.tiles.map((cell, i) => i === index ? { kind: cell.kind } : cell) };
}
