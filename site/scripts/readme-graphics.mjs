import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'https://swb.one';
const out = fileURLToPath(new URL('../../docs/assets/readme/', import.meta.url));
const padding = 16;
const locales = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'es', 'fr', 'de'];
const captures = [
  { route: '/', width: 900, components: [
    { name: 'flow-message', selector: '[data-exchange-window="grok-bot"], [data-exchange-window="slack"]', count: 2 },
    { name: 'flow-architecture', selector: '[data-deploy-grid]', width: 1140 },
  ] },
  { route: '/docs/get-started', width: 1180, components: [
    { name: 'connected', selector: '[data-app-picker="toggle"]' },
  ] },
];

const optimizer = spawnSync('oxipng', ['--version'], { stdio: 'ignore' });
if (optimizer.error || optimizer.status !== 0) {
  throw new Error('oxipng is required on PATH to generate README graphics', { cause: optimizer.error });
}

const images = [];
const browser = await chromium.launch();

async function capture(page, { name, selector, count = 1 }, locale, theme) {
  const file = `${locale}/${name}-${theme}.png`;
  const elements = page.locator(selector);
  const targets = await elements.all();
  if (targets.length !== count) {
    throw new Error(`${file}: expected ${count} matches for ${selector} at ${page.url()}, found ${targets.length}`);
  }

  await targets[0].evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  await page.evaluate(() => document.fonts.ready);
  await elements.locator('img').evaluateAll((images) =>
    Promise.all(images.filter((image) => image.getClientRects().length).map((image) => image.decode())));
  const boxes = await Promise.all(targets.map((target) => target.boundingBox()));
  if (boxes.some((box) => !box) || (boxes.length > 1 && boxes[0].y !== boxes[1].y)) {
    throw new Error(`Unexpected layout for ${file}`);
  }

  const left = Math.floor(Math.min(...boxes.map(({ x }) => x)));
  const top = Math.floor(Math.min(...boxes.map(({ y }) => y)));
  const right = Math.ceil(Math.max(...boxes.map(({ x, width }) => x + width)));
  const bottom = Math.ceil(Math.max(...boxes.map(({ y, height }) => y + height)));
  const viewport = page.viewportSize();
  if (left < 0 || top < 0 || right > viewport.width || bottom > viewport.height) {
    throw new Error(`Capture exceeds the viewport for ${file}`);
  }

  await elements.evaluateAll((nodes) => {
    for (const node of nodes) node.setAttribute('data-readme-capture', '');
  });
  const style = await page.addStyleTag({ content: `
    html, body, body :has([data-readme-capture]) {
      background: transparent !important;
    }
    body :not([data-readme-capture], [data-readme-capture] *, :has([data-readme-capture])) {
      visibility: hidden !important;
    }
    [data-readme-capture], [data-readme-capture] * {
      box-shadow: none !important;
    }
  ` });

  const path = join(out, file);
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  const clip = {
    x, y, width: Math.min(viewport.width, right + padding) - x,
    height: Math.min(viewport.height, bottom + padding) - y,
  };
  const screenshot = await page.screenshot({ clip, animations: 'disabled', omitBackground: true });
  const { data, width, height } = await page.evaluate(async (png) => {
    const bytes = Uint8Array.fromBase64(png);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let minX = bitmap.width;
    let minY = bitmap.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        if (!data[(y * bitmap.width + x) * 4 + 3]) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    if (maxX < 0) throw new Error('Capture is fully transparent');
    canvas.width = maxX - minX + 1;
    canvas.height = maxY - minY + 1;
    context.drawImage(bitmap, -minX, -minY);
    bitmap.close();
    return { data: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height };
  }, screenshot.toString('base64'));
  await writeFile(path, Buffer.from(data, 'base64'));
  images.push(path);
  console.log(`${file} ${width}x${height}`);

  await style.evaluate((node) => node.remove());
  await elements.evaluateAll((nodes) => {
    for (const node of nodes) node.removeAttribute('data-readme-capture');
  });
}

try {
  for (const locale of locales) {
    await mkdir(join(out, locale), { recursive: true });
    for (const colorScheme of ['light', 'dark']) {
      const page = await browser.newPage({
        deviceScaleFactor: 2, colorScheme, reducedMotion: 'reduce', locale: locale === 'en' ? 'en-US' : locale,
      });
      await page.route('https://static.cloudflareinsights.com/**', (route) => route.abort());
      for (const { route, width, components } of captures) {
        const localRoute = locale === 'en' ? route : `/${locale}${route === '/' ? '' : route}`;
        await page.setViewportSize({ width, height: 1100 });
        const response = await page.goto(new URL(localRoute, base).href, { waitUntil: 'domcontentloaded' });
        if (!response?.ok()) throw new Error(`Failed to load ${localRoute} (${response?.status()})`);
        await page.waitForFunction((theme) => document.documentElement.classList.contains(theme), colorScheme);
        if (await page.locator('html').getAttribute('lang') !== locale) {
          throw new Error(`Unexpected language for ${localRoute}`);
        }
        for (const component of components) {
          const captureWidth = component.width ?? width;
          if (captureWidth !== page.viewportSize().width) await page.setViewportSize({ width: captureWidth, height: 1100 });
          await capture(page, component, locale, colorScheme);
        }
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  if (images.length) {
    const result = spawnSync('oxipng', ['-o', '4', '--strip', 'safe', '--quiet', ...images], { stdio: 'inherit' });
    if (result.error || result.status !== 0) {
      throw result.error ?? new Error('oxipng failed');
    }
  }
}
