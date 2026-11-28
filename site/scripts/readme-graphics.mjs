import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'https://swb.one';
const out = fileURLToPath(new URL('../../docs/assets/readme/', import.meta.url));
const padding = 16;
const components = [
  { name: 'hero', route: '/', width: 900, selector: '.swb-board-wide' },
  { name: 'connected', route: '/docs/get-started', width: 1180, selector: '[data-app-picker]' },
  { name: 'flow-message', route: '/', width: 900, selector: '[data-exchange-window="grok-bot"], [data-exchange-window="slack"]' },
  { name: 'flow-architecture', route: '/', width: 1140, selector: '[data-deploy-grid]' },
];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();

try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ deviceScaleFactor: 2, colorScheme, reducedMotion: 'reduce', locale: 'en-US' });
    for (const { name, route, width, selector } of components) {
      await page.setViewportSize({ width, height: 1100 });
      await page.goto(new URL(route, base).href, { waitUntil: 'load' });
      await page.waitForFunction((theme) => document.documentElement.classList.contains(theme), colorScheme);
      const elements = page.locator(selector);
      const targets = await elements.all();
      if (targets.length !== (name === 'flow-message' ? 2 : 1)) {
        throw new Error(`Unexpected number of elements for ${name}`);
      }

      await targets[0].scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await elements.locator('img').evaluateAll((images) =>
        Promise.all(images.filter((image) => image.getClientRects().length).map((image) => image.decode())));
      const boxes = await Promise.all(targets.map((target) => target.boundingBox()));
      if (boxes.some((box) => !box) || (boxes.length > 1 && boxes[0].y !== boxes[1].y)) {
        throw new Error(`Unexpected layout for ${name}`);
      }

      const left = Math.floor(Math.min(...boxes.map(({ x }) => x))) - padding;
      const top = Math.floor(Math.min(...boxes.map(({ y }) => y))) - padding;
      const right = Math.ceil(Math.max(...boxes.map(({ x, width }) => x + width))) + padding;
      const bottom = Math.ceil(Math.max(...boxes.map(({ y, height }) => y + height))) + padding;
      if (left < 0 || top < 0 || right > width || bottom > page.viewportSize().height) {
        throw new Error(`Capture exceeds the viewport for ${name}`);
      }

      await elements.evaluateAll((nodes) => {
        for (const node of nodes) node.setAttribute('data-readme-capture', '');
      });
      await page.addStyleTag({ content: `
        html, body, body :has([data-readme-capture]) {
          background: transparent !important;
        }
        body :not([data-readme-capture], [data-readme-capture] *, :has([data-readme-capture])) {
          visibility: hidden !important;
        }
      ` });

      const path = join(out, `${name}-${colorScheme}.png`);
      const clip = { x: left, y: top, width: right - left, height: bottom - top };
      await page.screenshot({ path, clip, animations: 'disabled', omitBackground: true });
      const optimizer = spawnSync('oxipng', ['-o', '4', '--strip', 'safe', path], { stdio: 'inherit' });
      if (optimizer.error?.code !== 'ENOENT' && (optimizer.error || optimizer.status !== 0)) {
        throw optimizer.error ?? new Error(`oxipng failed for ${path}`);
      }

      console.log(`${name}-${colorScheme}.png ${clip.width * 2}x${clip.height * 2}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
