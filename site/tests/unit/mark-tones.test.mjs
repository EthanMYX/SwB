import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkTable, computeTable, edgeStats, markFiles, toneOf } from '../../scripts/mark-tones.mjs';

const table = JSON.parse(readFileSync(fileURLToPath(new URL('../../lib/mark-tones.json', import.meta.url)), 'utf8'));

function disc(size, edge, center, { alpha = 255, channels = 4 } = {}) {
  const data = Buffer.alloc(size * size * channels);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
      const [r, g, b] = distance > size * 0.44 ? edge : center;
      const i = (y * size + x) * channels;
      data.set([r, g, b], i);
      if (channels === 4) data[i + 3] = distance > size / 2 ? 0 : alpha;
    }
  }
  return { data, width: size, height: size, channels };
}

test('tone is dark or light only for neutral edges at the luminance limits', () => {
  assert.equal(toneOf({ luminance: 0.19, chroma: 0.1 }), 'dark');
  assert.equal(toneOf({ luminance: 0.2, chroma: 0.1 }), 'none');
  assert.equal(toneOf({ luminance: 0.81, chroma: 0.1 }), 'light');
  assert.equal(toneOf({ luminance: 0.8, chroma: 0.1 }), 'none');
  assert.equal(toneOf({ luminance: 0.01, chroma: 0.15 }), 'none');
  assert.equal(toneOf({ luminance: 0.95, chroma: 0.5 }), 'none');
  assert.equal(toneOf({ luminance: 0.5, chroma: 0 }), 'none');
});

test('edge statistics read only the outer band of the opaque disc', () => {
  const dark = edgeStats(disc(200, [0, 0, 0], [255, 255, 255]));
  assert.equal(toneOf(dark), 'dark');
  assert.ok(dark.luminance < 0.001);
  const light = edgeStats(disc(200, [255, 255, 255], [0, 0, 0]));
  assert.equal(toneOf(light), 'light');
  assert.ok(light.luminance > 0.999);
  const colored = edgeStats(disc(200, [217, 119, 87], [0, 0, 0]));
  assert.equal(toneOf(colored), 'none');
  assert.ok(colored.chroma > 0.5);
});

test('an edge that is mostly light reads as light even when art bleeds across it', () => {
  const size = 200;
  const { data, width, height, channels } = disc(size, [244, 241, 233], [56, 59, 62]);
  for (let y = size * 0.7; y < size; y++) for (let x = 0; x < size; x++) data.set([56, 59, 62], (y * size + x) * 4);
  const stats = edgeStats({ data, width, height, channels });
  assert.ok(stats.luminance < 0.8);
  assert.ok(stats.light > 0.5);
  assert.equal(toneOf(stats), 'light');
});

test('edge statistics ignore transparent corners and use the inscribed circle of opaque squares', () => {
  const clear = edgeStats(disc(200, [0, 0, 0], [255, 255, 255]));
  const square = edgeStats(disc(200, [0, 0, 0], [255, 255, 255], { channels: 3 }));
  assert.equal(toneOf(clear), 'dark');
  assert.equal(toneOf(square), 'dark');
  assert.throws(() => edgeStats(disc(20, [0, 0, 0], [0, 0, 0], { alpha: 100 })), /no opaque edge pixels/);
});

test('the table check fails for a missing, stale or changed entry', () => {
  const computed = { 'avatars/a.png': { tone: 'dark' }, 'avatars/b.png': { tone: 'none' } };
  assert.deepEqual(checkTable({ ...computed }, computed), []);
  assert.deepEqual(checkTable({ 'avatars/a.png': { tone: 'dark' } }, computed), ['avatars/b.png has no entry']);
  assert.deepEqual(checkTable({ ...computed, 'avatars/gone.png': { tone: 'none' } }, computed), ['avatars/gone.png is in the table and has no image']);
  assert.deepEqual(checkTable({ ...computed, 'avatars/a.png': { tone: 'light' } }, computed), ['avatars/a.png is light in the table and dark in the image']);
});

test('the committed table lists every mark image with its computed tone', async () => {
  const files = markFiles();
  assert.ok(files.some(({ key }) => key === 'avatars/conductor.png'));
  assert.deepEqual(checkTable(table, await computeTable(files)), []);
  assert.equal(table['avatars/conductor.png'].tone, 'dark');
  assert.equal(table['avatars/muse.png'].tone, 'light');
  assert.equal(table['avatars/claude.png'].tone, 'none');
});
