import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HERO_CELLS, HERO_SLOTS, flipTile, heroStart, settleTile, visibleMarks } from '../../lib/hero-cycle.ts';

const marks = Array.from({ length: 46 }, (_, i) => 'm' + i);
const agents = marks.filter((_, i) => i % 3 !== 2);
const seeded = (seed) => () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 0x100000000;
const unique = (state) => assert.equal(new Set(visibleMarks(state)).size, visibleMarks(state).length);

test('the start state fills the headline pair and every cell once', () => {
  const state = heroStart(marks, { a: 'm3', b: 'm7' });
  assert.equal(state.tiles.length, HERO_SLOTS + HERO_CELLS);
  assert.deepEqual(state.tiles.slice(0, 2).map(({ kind }) => kind), ['m3', 'm7']);
  unique(state);
});

test('a flip swaps one tile in place and keeps both faces until it settles', () => {
  const start = heroStart(marks, { a: 'm0', b: 'm1' });
  const flipped = flipTile(start, 5, marks, agents, seeded(1));
  assert.equal(flipped.tiles[5].prev, start.tiles[5].kind);
  assert.ok(!visibleMarks(start).includes(flipped.tiles[5].kind));
  assert.equal(flipTile(flipped, 5, marks, agents, seeded(2)), undefined);
  assert.deepEqual(settleTile(flipped, 5).tiles[5], { kind: flipped.tiles[5].kind });
});

test('a long run of overlapping flips never shows a mark twice and shows every mark', () => {
  const random = seeded(11);
  let state = heroStart(marks, { a: 'm0', b: 'm1' });
  const seen = new Set(visibleMarks(state));
  const flipping = [];
  for (let step = 0; step < 5000; step++) {
    if (flipping.length && (flipping.length > 6 || random() < .45)) state = settleTile(state, flipping.splice(Math.floor(random() * flipping.length), 1)[0]);
    else {
      const index = Math.floor(random() * state.tiles.length);
      const next = flipTile(state, index, marks, agents, random);
      if (next) {
        state = next;
        flipping.push(index);
      }
    }
    unique(state);
    assert.ok(state.tiles.slice(0, HERO_SLOTS).every(({ kind, prev }) => agents.includes(kind) && (!prev || agents.includes(prev))));
    visibleMarks(state).forEach((kind) => seen.add(kind));
  }
  assert.equal(seen.size, marks.length);
});

test('a headline flip waits when every agent is already showing', () => {
  const few = marks.slice(0, HERO_SLOTS + HERO_CELLS);
  const state = heroStart(few, { a: 'm0', b: 'm1' });
  assert.equal(flipTile(state, 0, few, agents), undefined);
  assert.equal(flipTile(state, 9, few, agents), undefined);
});
