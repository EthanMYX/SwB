import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { securityHeaders, withSecurityHeaders } from '../../worker/security-headers.ts';

const assertSecured = (response) => {
  for (const [name, value] of Object.entries(securityHeaders)) assert.equal(response.headers.get(name), value, name);
};

test('worker adds security headers to HTML and prompt markdown', async () => {
  for (const type of ['text/html; charset=utf-8', 'text/markdown; charset=utf-8']) {
    const response = withSecurityHeaders(new Response('body', { status: 200, headers: { 'content-type': type } }));
    assertSecured(response);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(await response.text(), 'body');
  }
});

test('worker adds security headers to responses with immutable headers', () => {
  const response = withSecurityHeaders(Response.redirect('https://swb.one/docs', 308));
  assertSecured(response);
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://swb.one/docs');
});

test('static asset headers match the worker headers', () => {
  const block = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8').split(/\n\s*\n/)
    .find((rule) => rule.startsWith('/*\n'));
  assert.ok(block, 'public/_headers needs a /* rule');
  const headers = Object.fromEntries(block.split('\n').slice(1).map((line) => {
    const index = line.indexOf(':');
    return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
  }));
  assert.deepEqual(headers, securityHeaders);
});

test('the policy allows only Cloudflare Web Analytics beyond self', () => {
  const policy = Object.fromEntries(securityHeaders['Content-Security-Policy'].split('; ').map((rule) => {
    const [name, ...sources] = rule.split(' ');
    return [name, sources];
  }));
  assert.deepEqual(policy['script-src'], ["'self'", "'unsafe-inline'", 'https://static.cloudflareinsights.com']);
  assert.deepEqual(policy['connect-src'], ["'self'", 'https://cloudflareinsights.com']);
  assert.deepEqual(policy['default-src'], ["'self'"]);
});
