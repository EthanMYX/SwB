#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const base = (process.env.SWB_LINK_BASE ?? 'http://localhost:3000').replace(/\/$/, '');
const root = new URL('../..', import.meta.url).pathname;
const pinned = /^\/(?:[a-z]{2}(?:-Han[st])?\/)?docs\/v1\.[01](?:[/?#]|$)/;
const ignoredFragments = /^(?:swb=|$)/;
const textSources = [
  ...walk('docs').filter((file) => /^docs\/(?:en|de|es|fr|ja|ko|zh-Han[st])\//.test(file)),
  ...readdirSync(root).filter((file) => /^README(?:\.[\w-]+)?\.md$/.test(file)),
  'docs/guide.md',
  ...walk('docs/prompts'), ...walk('guides'), ...walk('skills'), ...walk('src/switchboard'), ...walk('web/src'),
].filter((file) => /\.(?:md|mdx|txt|py|ts|tsx|json|ya?ml)$/.test(file) && !/(?:^|\/)tests?\//.test(file));

function walk(dir) {
  const full = join(root, dir);
  try { statSync(full); } catch { return []; }
  return readdirSync(full, { recursive: true }).map((file) => join(dir, String(file))).filter((file) => statSync(join(root, file)).isFile());
}

const pages = new Map();
async function load(path) {
  if (!pages.has(path)) pages.set(path, resolve(path));
  return pages.get(path);
}

async function resolve(path) {
  let url = base + path;
  let redirected = false;
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'swb-link-check curl' } });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url).href;
      redirected = true;
      continue;
    }
    const type = response.headers.get('content-type') ?? '';
    const body = type.includes('html') ? await response.text() : '';
    await response.body?.cancel().catch(() => {});
    const ids = new Set([...body.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
    const links = [...body.matchAll(/\shref="([^"]+)"/g)].map(([, href]) => href.replaceAll('&amp;', '&'));
    const canonical = body.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    const finalPath = new URL(url).pathname;
    const alias = canonical && !pinned.test(finalPath) && new URL(canonical).pathname !== finalPath ? new URL(canonical).pathname : undefined;
    return { status: response.status, redirected: redirected || Boolean(alias), alias, final: new URL(url).pathname + new URL(url).search, ids, links };
  }
  return { status: 'redirect loop', ids: new Set(), links: [] };
}

function local(href, from) {
  if (/^(?:mailto|tel|javascript|data):/.test(href)) return undefined;
  const url = new URL(href, base + from);
  if (url.origin === base) return url;
  if (url.hostname === 'swb.one' || url.hostname === 'www.swb.one') return new URL(url.pathname + url.search + url.hash, base);
  return undefined;
}

const failures = [];
const warnings = [];
const stale = [];
const seen = new Set();
const queue = [];
function enqueue(url, source) {
  const key = url.pathname + url.search + url.hash;
  const checkKey = key + ' ' + source;
  if (seen.has(checkKey)) return;
  seen.add(checkKey);
  queue.push({ url, source });
}

const sitemap = await (await fetch(base + '/sitemap.xml')).text();
for (const [, loc] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) enqueue(new URL(new URL(loc).pathname, base), 'sitemap.xml');
const serverDocs = readFileSync(join(root, 'pyproject.toml'), 'utf8').match(/^version = "(\d+\.\d+)/m)[1];
const servedSuffix = ` (as served by SwB ${serverDocs})`;
const agentText = /^(?:docs\/prompts|guides|skills|src\/switchboard)\//;
const docsLink = /^\/(?:([a-z]{2}(?:-Han[st])?)\/)?docs(?:\/v\d+\.\d+(?:\.\d+)?)?(?=[/#?]|$)/;
for (const file of textSources) {
  const text = readFileSync(join(root, file), 'utf8');
  const links = [
    ...[...text.matchAll(/https:\/\/(?:www\.)?swb\.one(?:\/[^\s<>()[\]"'\x60{}|\\^*]*)?/g)].map(([href]) => href),
    ...(agentText.test(file) ? [...text.matchAll(/(?<![\w./@%-])\/(?:[a-z]{2}(?:-Han[st])?\/)?docs(?:\/[\w./#?=&,%-]*)?/g)].map(([href]) => href) : []),
  ];
  for (const href of links) {
    const clean = href.replace(/[.,;:!?)]+$/, '');
    if (/\$\{|\{[a-z_]+\}|\/docs\/v$/i.test(clean)) continue;
    const url = local(clean, '/');
    enqueue(url, file);
    if (!agentText.test(file)) continue;
    const versioned = new URL(url);
    versioned.pathname = url.pathname.replace(docsLink, (_, lang) => (lang && lang !== 'en' ? '/' + lang : '') + '/docs/v' + serverDocs);
    enqueue(versioned, file + servedSuffix);
  }
}

const crawled = new Set();
async function check({ url, source }) {
  const path = url.pathname + url.search;
  const page = await load(path);
  const label = source + ' -> ' + url.pathname + url.search + url.hash;
  const report = pinned.test(source) ? warnings : failures;
  if (page.status !== 200) { report.push(label + ' (' + page.status + ')'); return; }
  const keptAlias = page.alias && agentText.test(source);
  if (page.redirected && !keptAlias && !pinned.test(source) && !source.endsWith(servedSuffix)) stale.push(label + ' (' + (page.alias ? 'alias of ' + page.alias : 'redirects to ' + page.final) + ')');
  const fragment = decodeURIComponent(url.hash.slice(1));
  if (fragment && !ignoredFragments.test(fragment) && !page.ids.has(fragment)) report.push(label + ' (missing #' + fragment + ')');
  if (page.alias || crawled.has(page.final)) return;
  crawled.add(page.final);
  for (const href of page.links) {
    const next = local(href, page.final);
    if (next && !/^\/(?:_next|cdn-cgi)\//.test(next.pathname)) enqueue(next, page.final);
  }
}

const workers = Array.from({ length: Number(process.env.SWB_LINK_CONCURRENCY ?? 12) }, async () => {
  while (queue.length) await check(queue.shift());
});
await Promise.all(workers);

for (const warning of warnings) console.warn('pinned: ' + warning);
const readme = /^README(?:\.[\w-]+)?\.md /;
for (const link of stale) console[readme.test(link) ? 'warn' : 'error']('stale: ' + link);
const staleFailures = stale.filter((link) => !readme.test(link)).length;
for (const failure of failures) console.error('broken: ' + failure);
console.log('checked ' + seen.size + ' links on ' + crawled.size + ' pages, ' + failures.length + ' broken, ' + stale.length + ' stale, ' + warnings.length + ' in pinned docs');
process.exit(failures.length || staleFailures ? 1 : 0);
