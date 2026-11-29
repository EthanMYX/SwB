import { crc32 } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import * as config from './readme-render/config.mjs';

const { values: args } = parseArgs({ options: {
  only: { type: 'string' }, locales: { type: 'string' }, themes: { type: 'string' },
  out: { type: 'string' }, preview: { type: 'string' }, strict: { type: 'boolean' },
} });

const fonts = process.env.SWB_README_FONTS ??= join(homedir(), '.cache', 'swb-readme-fonts');
const regions = { ja: 'JP', ko: 'KR', 'zh-Hans': 'SC', 'zh-Hant': 'TC' };
await mkdir(fonts, { recursive: true });
for (const region of Object.values(regions)) {
  const path = join(fonts, 'NotoSans' + region + '-VF.otf');
  if (existsSync(path)) continue;
  const response = await fetch('https://github.com/notofonts/noto-cjk/raw/main/Sans/Variable/OTF/Subset/NotoSans' + region + '-VF.otf');
  if (!response.ok) throw new Error('Noto Sans ' + region + ' download failed with ' + response.status);
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
}

const { components, shell, visibleCopy } = await import('./readme-render/templates.mjs');

const banned = [/[:;—–：；]/, / · /, /\b(no|not|never|without|none|nothing|cannot|can't|don't|doesn't|isn't|won't)\b/i, /(不|没有|沒有|无法|無法|ない|ません|않|없)/];
const offending = visibleCopy().filter((text) => banned.some((rule) => rule.test(text)));
if (offending.length) {
  const message = 'Visible copy breaks the copy rules: ' + offending.join(' | ');
  if (args.strict) throw new Error(message);
  console.warn(message);
}

const out = args.out ?? fileURLToPath(new URL('../../docs/assets/readme/', import.meta.url));
const pick = (value, all) => value ? value.split(',') : all;
const names = pick(args.only, Object.keys(components).filter((name) => !components[name].optional));
const locales = pick(args.locales, config.locales);
const themes = pick(args.themes, config.themes);
const scratch = fileURLToPath(new URL('../.generated/readme-render/', import.meta.url));
await mkdir(scratch, { recursive: true });

const started = performance.now();
const images = [];
const browser = await chromium.launch();
try {
  await Promise.all(themes.map(async (theme) => {
    const page = await browser.newPage({ viewport: { width: config.canvas.width + 80, height: 1200 }, deviceScaleFactor: config.canvas.scale, colorScheme: theme });
    for (const locale of locales) {
      const html = join(scratch, locale + '-' + theme + '.html');
      await writeFile(html, shell(locale, theme));
      await page.goto('file://' + html);
      for (const name of names) {
        const component = components[name];
        if (!component.localized && locale !== locales[0]) continue;
        const render = async (markup) => {
          await page.evaluate((markup) => {
            const root = document.getElementById('c');
            root.innerHTML = markup;
            for (const script of root.querySelectorAll('script')) {
              const run = document.createElement('script');
              run.textContent = script.textContent;
              script.replaceWith(run);
            }
          }, markup);
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
          });
          const shot = await page.locator('#c').screenshot({ omitBackground: true, animations: 'disabled' });
          return page.evaluate(async ({ png, fill, trim }) => {
            const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(png)], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext('2d');
            context.drawImage(bitmap, 0, 0);
            const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
            let [minX, minY, maxX, maxY] = [bitmap.width, bitmap.height, -1, -1];
            for (let y = 0; y < bitmap.height; y++) {
              for (let x = 0; x < bitmap.width; x++) {
                if (!data[(y * bitmap.width + x) * 4 + 3]) continue;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
            if (maxX < 0) throw new Error('Render is empty');
            if (!trim) [minX, maxX] = [0, bitmap.width - 1];
            if (trim === 'right') minX = 0;
            canvas.width = maxX - minX + 1;
            [minY, maxY] = [0, bitmap.height - 1];
            canvas.height = maxY - minY + 1;
            context.fillStyle = fill;
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(bitmap, -minX, -minY);
            return { png: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height };
          }, { png: shot.toString('base64'), fill: config.background[theme], trim: component.trim ?? config.canvas.trim });
          };
        const data = await render(component.render(locale, theme));
        const file = component.localized ? join(locale, name + '-' + theme + '.png') : name + '-' + theme + '.png';
        await mkdir(join(out, component.localized ? locale : ''), { recursive: true });
        await writeFile(join(out, file), Buffer.from(data.png, 'base64'));
        if (component.variants) {
          const frames = [data.png];
          for (let v = 1; v < component.variants; v++) frames.push((await render(component.render(locale, theme, v))).png);
          const parts = await page.evaluate(async ({ frames, hold, fade, steps }) => {
            const bitmaps = await Promise.all(frames.map((png) => createImageBitmap(new Blob([Uint8Array.fromBase64(png)], { type: 'image/png' }))));
            const [W, H] = [bitmaps[0].width, bitmaps[0].height];
            const canvas = document.createElement('canvas');
            [canvas.width, canvas.height] = [W, H];
            const context = canvas.getContext('2d', { willReadFrequently: true });
            const sequence = [];
            bitmaps.forEach((bitmap, i) => {
              context.globalAlpha = 1;
              context.drawImage(bitmap, 0, 0);
              sequence.push({ image: context.getImageData(0, 0, W, H), delay: hold - fade });
              for (let k = 1; k < steps; k++) {
                context.globalAlpha = 1;
                context.drawImage(bitmap, 0, 0);
                context.globalAlpha = k / steps;
                context.drawImage(bitmaps[(i + 1) % bitmaps.length], 0, 0);
                sequence.push({ image: context.getImageData(0, 0, W, H), delay: Math.round(fade / (steps - 1)) });
              }
            });
            const crop = document.createElement('canvas');
            const cropContext = crop.getContext('2d');
            const parts = [];
            let previous;
            for (const { image, delay } of sequence) {
              let [x0, y0, x1, y1] = [0, 0, W - 1, H - 1];
              if (previous) {
                [x0, y0, x1, y1] = [W, H, -1, -1];
                const [a, b] = [image.data, previous.data];
                for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
                  const o = (y * W + x) * 4;
                  if (a[o] === b[o] && a[o + 1] === b[o + 1] && a[o + 2] === b[o + 2]) continue;
                  if (x < x0) x0 = x;
                  if (x > x1) x1 = x;
                  if (y < y0) y0 = y;
                  if (y > y1) y1 = y;
                }
                if (x1 < 0) { parts.at(-1).delay += delay; continue; }
              }
              [crop.width, crop.height] = [x1 - x0 + 1, y1 - y0 + 1];
              cropContext.putImageData(image, -x0, -y0, x0, y0, crop.width, crop.height);
              parts.push({ x: x0, y: y0, width: crop.width, height: crop.height, delay, png: crop.toDataURL('image/png').split(',')[1] });
              previous = image;
            }
            return parts;
          }, { frames, ...config.animation });
          const chunks = (png) => {
            const list = [];
            for (let o = 8; o < png.length; o += 12 + png.readUInt32BE(o)) list.push({ type: png.toString('ascii', o + 4, o + 8), data: png.subarray(o + 8, o + 8 + png.readUInt32BE(o)) });
            return list;
          };
          const chunk = (type, body) => {
            const head = Buffer.alloc(4);
            head.writeUInt32BE(body.length);
            const typed = Buffer.concat([Buffer.from(type, 'ascii'), body]);
            const crc = Buffer.alloc(4);
            crc.writeUInt32BE(crc32(typed) >>> 0);
            return Buffer.concat([head, typed, crc]);
          };
          const decoded = parts.map((part) => ({ ...part, chunks: chunks(Buffer.from(part.png, 'base64')) }));
          const ihdr = decoded[0].chunks.find(({ type }) => type === 'IHDR').data;
          if (decoded.some((part) => !part.chunks.find(({ type }) => type === 'IHDR').data.subarray(8).equals(ihdr.subarray(8)))) throw new Error('Frame formats differ');
          const actl = Buffer.alloc(8);
          actl.writeUInt32BE(decoded.length);
          const body = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('acTL', actl)];
          let sequenceNumber = 0;
          for (const [i, part] of decoded.entries()) {
            const fctl = Buffer.alloc(26);
            fctl.writeUInt32BE(sequenceNumber++, 0);
            fctl.writeUInt32BE(part.width, 4);
            fctl.writeUInt32BE(part.height, 8);
            fctl.writeUInt32BE(part.x, 12);
            fctl.writeUInt32BE(part.y, 16);
            fctl.writeUInt16BE(part.delay, 20);
            fctl.writeUInt16BE(1000, 22);
            body.push(chunk('fcTL', fctl));
            for (const { type, data: idat } of part.chunks) {
              if (type !== 'IDAT') continue;
              if (i === 0) { body.push(chunk('IDAT', idat)); continue; }
              const seq = Buffer.alloc(4);
              seq.writeUInt32BE(sequenceNumber++);
              body.push(chunk('fdAT', Buffer.concat([seq, idat])));
            }
          }
          body.push(chunk('IEND', Buffer.alloc(0)));
          const apng = Buffer.concat(body);
          await writeFile(join(out, file), apng);
          console.log(file + ' APNG ' + decoded.length + ' frames ' + (apng.length / 1048576).toFixed(2) + ' MB');
        }
        images.push({ file, width: data.width, height: data.height });
      }
    }
    await page.close();
  }));
} finally {
  await browser.close();
}

const optimizer = spawnSync('oxipng', ['--version'], { stdio: 'ignore' });
if (!optimizer.error && optimizer.status === 0) {
  spawnSync('oxipng', ['-o', '4', '--strip', 'safe', '--quiet', ...images.map(({ file }) => join(out, file))], { stdio: 'inherit' });
}

for (const { file, width, height } of images.sort((a, b) => a.file.localeCompare(b.file))) {
  console.log(file + ' ' + width + 'x' + height + ' (' + width / config.canvas.scale + 'x' + height / config.canvas.scale + ' at 1x)');
}

if (args.preview) {
  for (const { file } of images) {
    await mkdir(join(args.preview, file, '..'), { recursive: true });
    await copyFile(join(out, file), join(args.preview, file));
  }
  const rows = images.map(({ file }) => {
    const dark = file.includes('-dark.png');
    return '<figure style="margin:0 0 24px;padding:24px;background:' + (dark ? '#0d1117' : '#ffffff') + '"><figcaption style="font:12px Inter,sans-serif;color:#888;margin-bottom:8px">' + file + '</figcaption><img src="' + file + '" style="width:' + config.canvas.width + 'px;max-width:100%"></figure>';
  });
  await writeFile(join(args.preview, 'index.html'), '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888">' + rows.join('') + '</body>');
}

console.log(images.length + ' images in ' + ((performance.now() - started) / 1000).toFixed(1) + 's');
