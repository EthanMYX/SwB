#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Terminal, Webhook } from 'lucide-react';

const site = fileURLToPath(new URL('../', import.meta.url));
const spec = JSON.parse(readFileSync(join(site, 'lib/mark-margins.json'), 'utf8'));
const dir = join(site, 'public/avatars');
const N = 256;
const SIZE = 512;

function disc(data, n, cx, cy, r, isInk) {
  if (!r) return false;
  let hits = 0;
  for (let k = 0; k < 72; k++) {
    const x = Math.round(cx + r * Math.cos(k * Math.PI / 36));
    const y = Math.round(cy + r * Math.sin(k * Math.PI / 36));
    if (x >= 0 && y >= 0 && x < n && y < n && isInk((y * n + x) * 4)) hits++;
  }
  return hits / 72 >= spec.discRim;
}

export async function measure(file, threshold = 48, N = 256) {
  const { data } = await sharp(file).resize(N, N, { fit: 'fill', kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const c = N / 2;
  const at = (x, y) => (y * N + x) * 4;
  const ring = [[], [], []];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) / c;
    const i = at(x, y);
    if (d >= 0.93 && d <= 0.985 && data[i + 3] > 128) for (let k = 0; k < 3; k++) ring[k].push(data[i + k]);
  }
  let ringCount = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) / c;
    if (d >= 0.93 && d <= 0.985) ringCount++;
  }
  const bg = ring[0].length * 2 > ringCount ? ring.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) : null;
  let ink = 0;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (Math.hypot(x + 0.5 - c, y + 0.5 - c) / c >= 0.985) continue;
    const i = at(x, y);
    if (data[i + 3] <= 128 || (bg && Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]) <= threshold)) continue;
    ink++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  return {
    bg,
    disc: disc(data, N, (x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, Math.min(w, h) / Math.max(w, h) >= 0.9 && Math.min(w, h) * 0.46, (i) => data[i + 3] > 128 && !(bg && Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]) <= threshold)),
    size: Math.max(w, h) / N,
    aspect: Math.min(w, h) / Math.max(w, h),
    density: ink / (w * h),
    center: [(x0 + x1 + 1) / 2 / N, (y0 + y1 + 1) / 2 / N],
  };
}

export function target(name, m) {
  if (spec.classes[name] === 'full-bleed') return { cls: 'full-bleed', value: spec.fullBleed.target, tolerance: spec.fullBleed.tolerance };
  const g = spec.glyph;
  const value = Math.min(g.max, Math.max(g.min, g.base - g.density * (m.density - 0.5)));
  return { cls: 'glyph', value, tolerance: g.tolerance };
}

async function fix(file, m, t) {
  const k = t.value / m.size;
  const scaled = Math.round(SIZE * k);
  const background = m.bg ? { r: m.bg[0], g: m.bg[1], b: m.bg[2], alpha: 1 } : { r: 0, g: 0, b: 0, alpha: 0 };
  const base = sharp(file).resize(SIZE, SIZE, { fit: 'fill' });
  const art = await (m.bg ? base.flatten({ background }) : base.ensureAlpha()).resize(scaled, scaled, { kernel: 'lanczos3' })
    .extend({ top: SIZE, bottom: SIZE, left: SIZE, right: SIZE, background }).toBuffer();
  const left = Math.round(m.center[0] * scaled - SIZE / 2) + SIZE;
  const top = Math.round(m.center[1] * scaled - SIZE / 2) + SIZE;
  const square = await sharp(art).extract({ left, top, width: SIZE, height: SIZE }).toBuffer();
  const circle = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><circle cx="256" cy="256" r="256"/></svg>');
  writeFileSync(file, await sharp(square).composite([{ input: circle, blend: 'dest-in' }]).png({ compressionLevel: 9 }).toBuffer());
}

const files = Object.fromEntries([
  ...readdirSync(dir).filter((name) => /\.(png|webp)$/.test(name) && !spec.skip.includes(name)).map((name) => [name, join(dir, name)]),
  ...Object.entries(spec.files).map(([name, path]) => [name, join(site, path)]),
]);
const names = Object.keys(files).sort();
const mode = process.argv[2];
const only = process.argv.slice(3);
let failed = 0;
for (const name of names) {
  const file = files[name];
  const threshold = spec.classes[name] === 'full-bleed' ? spec.fullBleed.threshold : spec.glyph.threshold;
  const m = await measure(file, threshold);
  const t = target(name, m);
  const inTile = t.cls === 'glyph' && m.disc;
  const off = Math.abs(m.size - t.value) > t.tolerance;
  const small = [];
  for (const px of spec.sizes) {
    const n = px * 2;
    const s = await measure(file, threshold, n);
    if (Math.abs(s.size - t.value) > t.tolerance + 2 / n) small.push(px + 'px ' + s.size.toFixed(3));
  }
  const row = name.padEnd(24) + t.cls.padEnd(11) + 'size ' + m.size.toFixed(3) + ' target ' + t.value.toFixed(3) + (off ? '  OUT' : '') + (inTile ? '  DISC' : '') + (small.length ? '  SMALL ' + small.join(' ') : '');
  if (inTile || small.length) failed++;
  if (mode === '--fix' && off && (!only.length || only.includes(name))) {
    await fix(file, m, t);
    console.log(row + '  fixed');
  } else {
    if (off) failed++;
    if (off || mode === '--list') console.log(row);
  }
}

const lucide = { webhook: Webhook, mcp: Terminal };

async function platformMeasure(kind, source) {
  const svg = lucide[kind] ? renderToStaticMarkup(createElement(lucide[kind], { color: '#000', size: 24 })) : readFileSync(join(site, source), 'utf8');
  const file = await sharp(Buffer.from(svg.replaceAll('currentColor', '#000')), { density: 768 }).resize(SIZE, SIZE, { fit: 'fill' })
    .flatten({ background: '#ffffff' }).png().toBuffer();
  const { data } = await sharp(file).resize(N, N).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let ink = 0;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    if (Math.hypot(data[i] - 255, data[i + 1] - 255, data[i + 2] - 255) <= spec.glyph.threshold) continue;
    ink++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const white = (i) => Math.hypot(data[i] - 255, data[i + 1] - 255, data[i + 2] - 255) > spec.glyph.threshold;
  const reach = (scale) => {
    let far = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!white((y * N + x) * 4)) continue;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) far = Math.max(far, Math.hypot((x + dx) / N - 0.5, (y + dy) / N - 0.5) * scale);
    }
    return far;
  };
  return { reach, size: Math.max(w, h) / N, density: ink / (w * h), disc: disc(data, N, (x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, Math.min(w, h) / Math.max(w, h) >= 0.9 && Math.min(w, h) * 0.46, white) };
}

for (const [kind, source] of Object.entries(spec.platform.sources)) {
  const m = await platformMeasure(kind, source);
  const t = target(kind, m);
  const scale = spec.platform.scale[kind] ?? spec.platform.default;
  const size = m.size * scale;
  const off = Math.abs(size - t.value) > t.tolerance;
  const clip = m.reach(scale) > 0.5 - spec.clipMargin;
  const row = kind.padEnd(24) + 'platform   size ' + size.toFixed(3) + ' target ' + t.value.toFixed(3) + (off ? '  OUT' : '') + (m.disc ? '  DISC' : '') + (clip ? '  CLIP' : '');
  if (m.disc || clip) failed++;
  if (mode === '--fix' && off && (!only.length || only.includes(kind))) {
    spec.platform.scale[kind] = Math.round((t.value / m.size) * 1000) / 1000;
    writeFileSync(join(site, 'lib/mark-margins.json'), JSON.stringify(spec, null, 2) + '\n');
    console.log(row + '  fixed');
  } else {
    if (off) failed++;
    if (off || mode === '--list') console.log(row);
  }
}
if (mode === '--check') {
  if (failed) {
    console.error(failed + ' marks are outside the margin spec. See site/lib/MARKS.md.');
    process.exit(1);
  }
  console.log('mark margins ok (' + names.length + ' marks)');
}
