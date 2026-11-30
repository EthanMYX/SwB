import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heroStart, rotateCells, settleCells, swapPair } from '../../lib/hero-cycle.ts';

const marks = Array.from({ length: 43 }, (_, i) => 'm' + i);
const agents = marks.filter((_, i) => i % 3 !== 2);
const seeded = (seed) => () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 0x100000000;

const visible = (state) => [state.pair.a, state.pair.b, ...state.cells.map(({ kind }) => kind)];

test('the start state fills every cell once and keeps the pair out of the rosette', () => {
  const state = heroStart(marks, { a: 'm3', b: 'm7' });
  assert.equal(state.cells.length, 25);
  assert.equal(new Set(visible(state)).size, 27);
  assert.ok(!state.cells.some(({ kind }) => kind === 'm3' || kind === 'm7'));
});

test('a pair swap trades the headline marks with two rosette cells', () => {
  const start = heroStart(marks, { a: 'm0', b: 'm1' });
  const { picked, state } = swapPair(start, agents, seeded(5));
  assert.equal(picked.length, 2);
  assert.notEqual(picked[0], picked[1]);
  assert.deepEqual(state.pair, { a: start.cells[picked[0]].kind, b: start.cells[picked[1]].kind });
  assert.deepEqual([state.cells[picked[0]].kind, state.cells[picked[1]].kind], ['m0', 'm1']);
  assert.deepEqual(new Set(visible(state)), new Set(visible(start)));
});

test('rotation shows every mark over time and never shows one mark twice', () => {
  const random = seeded(11);
  let state = heroStart(marks, { a: 'm0', b: 'm1' });
  const seen = new Set(visible(state));
  for (let round = 0; round < 40; round++) {
    const turn = rotateCells(state, marks, random);
    assert.ok(turn);
    assert.ok(turn.picked.length >= 1 && turn.picked.length <= 2);
    state = settleCells(turn.state, turn.picked);
    const now = visible(state);
    assert.equal(new Set(now).size, now.length);
    now.forEach((kind) => seen.add(kind));
    const swap = swapPair(state, agents, random);
    if (swap) assert.ok(agents.includes(swap.state.pair.a) && agents.includes(swap.state.pair.b));
    if (swap) state = swap.state;
  }
  assert.equal(seen.size, marks.length);
});

test('a pair swap only lifts agents out of the rosette', () => {
  const random = seeded(9);
  let state = heroStart(marks, { a: 'm0', b: 'm1' });
  for (let round = 0; round < 60; round++) {
    const swap = swapPair(state, agents, random);
    assert.ok(swap);
    assert.ok(agents.includes(swap.state.pair.a) && agents.includes(swap.state.pair.b));
    state = swap.state;
  }
});

test('rotation waits when every mark is already showing', () => {
  const state = heroStart(marks.slice(0, 27), { a: 'm0', b: 'm1' });
  assert.equal(rotateCells(state, marks.slice(0, 27), seeded(3)), undefined);
});
