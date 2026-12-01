import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const { values: args } = parseArgs({ options: {
  sha: { type: 'string' }, locales: { type: 'string' }, themes: { type: 'string' }, width: { type: 'string' },
  port: { type: 'string' }, out: { type: 'string' }, selector: { type: 'string' }, work: { type: 'string' },
  seconds: { type: 'string' }, start: { type: 'string' }, origin: { type: 'string' }, scale: { type: 'string' }, fps: { type: 'string' }, fade: { type: 'string' }, seed: { type: 'string' }, pairs: { type: 'string' },
} });
if (!args.sha && !args.origin) throw new Error('Pass --sha <commit> to build the site at that commit, or --origin <url> of a running site');

const repo = fileURLToPath(new URL('../../', import.meta.url));
const locales = (args.locales ?? 'en,de,es,fr,ja,ko,zh-Hans,zh-Hant').split(',');
const themes = (args.themes ?? 'light,dark').split(',');
const width = Number(args.width ?? 1440);
const port = Number(args.port ?? 3917);
const selector = args.selector ?? 'section.swb-hero-grid';
const out = args.out ?? join(repo, 'docs/assets/readme');
const seconds = Number(args.seconds ?? 33.6);
const start = Number(args.start ?? 11.5);
const fps = Number(args.fps ?? 10);
const scale = Number(args.scale ?? 1);
const fade = Number(args.fade ?? .4);
const seed = Number(args.seed ?? 0x5eed);
const pairs = args.pairs ?? 'claude.chatgpt,claude-code.codex,grok.muse,claude.chatgpt';
const run = (command, list, cwd) => {
  const result = spawnSync(command, list, { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(command + ' ' + list.join(' ') + ' failed with ' + result.status);
};

const build = () => {
  const sha = spawnSync('git', ['rev-parse', args.sha], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  if (!sha) throw new Error('Unknown commit ' + args.sha);
  const tree = join(args.work ?? join(homedir(), '.cache', 'swb-readme-hero'), sha);
  if (!existsSync(tree)) run('git', ['worktree', 'add', '--detach', tree, sha], repo);
  run('pnpm', ['install', '--frozen-lockfile'], tree);
  if (!existsSync(join(tree, 'site/.next/BUILD_ID'))) run('pnpm', ['--dir', 'site', 'build'], tree);
  return spawn('pnpm', ['--dir', 'site', 'exec', 'next', 'start', '--port', String(port)], { cwd: tree, stdio: 'inherit', detached: true });
};

const seeded = (value) => {
  let state = value;
  Math.random = () => {
    state = state + 0x6d2b79f5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
};

const pin = (now) => {
  const seen = (window.__swbPinned ??= new Map());
  for (const animation of document.getAnimations()) {
    if (!seen.has(animation)) {
      seen.set(animation, now - (Number(animation.currentTime) || 0));
      animation.pause();
    }
    animation.currentTime = Math.max(0, now - seen.get(animation));
  }
};

const server = args.origin ? null : build();
const origin = args.origin ?? 'http://127.0.0.1:' + port;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(origin + '/')).ok) break; } catch {}
    if (i > 120) throw new Error('The site did not start on ' + origin);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const browser = await chromium.launch();
  try {
    for (const theme of themes) {
      for (const locale of locales) {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: scale, colorScheme: theme });
        await context.addInitScript((value) => localStorage.setItem('theme', value), theme);
        await context.addInitScript(seeded, seed);
        const page = await context.newPage();
        await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
        await page.clock.pauseAt(new Date('2026-01-01T00:00:00Z'));
        await page.goto(origin + (locale === 'en' ? '/' : '/' + locale) + '?pairs=' + pairs, { waitUntil: 'networkidle' });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
        });
        const clip = await page.evaluate((root) => {
          const hero = document.querySelector(root);
          for (const extra of hero.querySelectorAll('.swb-hero-controls')) extra.style.visibility = 'hidden';
          const copy = hero.querySelector('.swb-hero-copy'), lead = hero.querySelector('.swb-hero-lead'), sub = hero.querySelector('.swb-hero-sub');
          const ring = [...hero.querySelectorAll('.swb-hex')].map((node) => node.getBoundingClientRect()).find(({ width }) => width > 0);
          const top = lead.getBoundingClientRect().top, bottom = sub.getBoundingClientRect().bottom;
          copy.style.transformOrigin = 'left center';
          copy.style.transform = 'translateY(' + (ring.top + ring.height / 2 - (top + bottom) / 2) + 'px) scale(1.2)';
          const left = copy.getBoundingClientRect().left, right = ring.right;
          const height = ring.height + 32, width = Math.max(right - left + 32, height * 2);
          return { x: Math.round((left + right - width) / 2), y: Math.round(ring.top - 16 + scrollY), width: Math.round(width), height: Math.round(height) };
        }, selector);
        const step = 1000 / fps, count = Math.round(seconds * fps), warm = Math.round(start * fps);
        const frames = [];
        for (let i = 0; i < warm + count; i++) {
          await page.evaluate(pin, i * step);
          if (i >= warm) frames.push(await page.screenshot({ clip, caret: 'hide' }));
          await page.clock.runFor(step);
        }
        await context.close();
        const blend = Math.round(fade * fps);
        for (let i = 0; i < blend; i++) {
          const index = count - blend + i, alpha = (i + 1) / (blend + 1);
          const overlay = await sharp(frames[0]).removeAlpha().ensureAlpha(alpha).png().toBuffer();
          frames[index] = await sharp(frames[index]).composite([{ input: overlay }]).png().toBuffer();
        }
        const dir = await mkdtemp(join(tmpdir(), 'swb-banner-'));
        try {
          for (const [i, frame] of frames.entries()) await sharp(frame).removeAlpha().toFile(join(dir, String(i).padStart(4, '0') + '.png'));
          const file = join(out, locale, 'banner-' + theme + '.png');
          await mkdir(join(out, locale), { recursive: true });
          run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, '%04d.png'),
            '-vf', 'split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=none',
            '-plays', '0', '-f', 'apng', file], repo);
          console.log(file);
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  if (server) process.kill(-server.pid);
}
