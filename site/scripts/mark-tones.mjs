#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const site = fileURLToPath(new URL('../', import.meta.url));
const tableFile = join(site, 'lib/mark-tones.json');
const sources = [
  { prefix: 'avatars', dir: join(site, 'public/avatars') },
  { prefix: 'marks', dir: join(site, 'public/marks') },
  { prefix: 'slack-avatars', dir: join(site, '../src/switchboard/slack/avatars'), only: ['capy.png'] },
];
const band = 0.12;
const neutral = 0.15;

export function toneOf({ luminance, chroma, light = 0 }) {
  if (light >= 0.5) return 'light';
  if (chroma >= neutral) return 'none';
  if (luminance < 0.2) return 'dark';
  if (luminance > 0.8) return 'light';
  return 'none';
}

const linear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

export function edgeStats({ data, width, height, channels }) {
  const cx = width / 2;
  const cy = height / 2;
  const opaque = (i) => (channels === 4 ? data[i + 3] / 255 > 0.5 : true);
  let radius = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (opaque((y * width + x) * channels)) radius = Math.max(radius, Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
    }
  }
  radius = Math.min(radius, width / 2, height / 2);
  let count = 0;
  let luminance = 0;
  let chroma = 0;
  let light = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (!opaque(i) || distance > radius || distance < radius * (1 - band)) continue;
      const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
      const pixel = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      luminance += pixel;
      chroma += spread;
      if (pixel > 0.8 && spread < neutral) light++;
      count++;
    }
  }
  if (!count) throw new Error('mark has no opaque edge pixels');
  return { luminance: luminance / count, chroma: chroma / count, light: light / count };
}

export function markFiles() {
  return sources.flatMap(({ prefix, dir, only }) => readdirSync(dir)
    .filter((name) => (only ? only.includes(name) : ['.png', '.webp'].includes(extname(name))))
    .map((name) => ({ key: `${prefix}/${name}`, path: join(dir, name) })))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export async function computeTable(files = markFiles()) {
  const table = {};
  for (const { key, path } of files) {
    const { data, info } = await sharp(path).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const stats = edgeStats({ data, width: info.width, height: info.height, channels: info.channels });
    table[key] = { tone: toneOf(stats), luminance: +stats.luminance.toFixed(3), chroma: +stats.chroma.toFixed(3) };
  }
  return table;
}

export function checkTable(committed, computed) {
  const problems = [];
  for (const key of Object.keys(computed)) {
    if (!committed[key]) problems.push(`${key} has no entry`);
    else if (committed[key].tone !== computed[key].tone) problems.push(`${key} is ${committed[key].tone} in the table and ${computed[key].tone} in the image`);
  }
  for (const key of Object.keys(committed)) {
    if (!computed[key]) problems.push(`${key} is in the table and has no image`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const computed = await computeTable();
  if (process.argv.includes('--check')) {
    const problems = checkTable(JSON.parse(readFileSync(tableFile, 'utf8')), computed);
    if (problems.length) {
      console.error(problems.join('\n') + '\nRun node scripts/mark-tones.mjs to update lib/mark-tones.json.');
      process.exit(1);
    }
    console.log(`mark tones ok (${Object.keys(computed).length} marks)`);
  } else {
    writeFileSync(tableFile, JSON.stringify(computed, null, 2) + '\n');
    console.log(`wrote ${basename(tableFile)} (${Object.keys(computed).length} marks)`);
  }
}
