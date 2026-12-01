import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { createServer } from "vite"

const helpUrl = "https://swb.one/docs/updating"
const status = {
  current: "1.0.0",
  available: null,
  action: null,
  reason: null,
  can_apply: false,
  started: false,
  help_url: helpUrl,
}
const session = { signed_in: true, csrf: "fixture-csrf" }
let server
let AboutPage
let updateQuery
let requestUpdate

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, watch: null, ws: false },
    appType: "custom",
  })
  ;({ AboutPage } = await server.ssrLoadModule("/src/pages/about.tsx"))
  ;({ updateQuery, requestUpdate } = await server.ssrLoadModule("/src/lib/console-update.ts"))
})
after(() => server?.close())

function render({ owner = session, update = status } = {}) {
  const client = new QueryClient()
  client.setQueryData(["session"], owner)
  client.setQueryData(["about"], { version: "1.0.0", commit: "unknown", build_date: "unknown", blocks: [] })
  client.setQueryData(updateQuery.queryKey, update)
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(MemoryRouter, null, createElement(AboutPage))))
}

test("only the owner sees the update row and requests require a CSRF token", () => {
  assert.doesNotMatch(render({ owner: { signed_in: false, csrf: null } }), />Update<\/dt>/)
  assert.match(render(), /<button[^>]*>Check and update<\/button>/)
  assert.match(render({ owner: { ...session, csrf: null } }), /<button[^>]* disabled=""[^>]*>Check and update<\/button>/)
})

test("shows an update button for a managed release and status for a queued update", () => {
  const available = { ...status, available: "1.0.1", can_apply: true, reason: "disabled" }
  const offered = render({ update: available })
  assert.match(offered, />1\.0\.1<\/span>/)
  assert.match(offered, /<button[^>]*>Update<\/button>/)
  assert.doesNotMatch(offered, /Update guide|>disabled</)
  const started = render({ update: { ...available, started: true, reason: "idle" } })
  assert.match(started, /role="status">Update queued<\/span>/)
  assert.doesNotMatch(started, /<button[^>]*>Update<\/button>/)
})

test("shows a manual action as text and links only to fixed SwB docs", () => {
  const manual = { ...status, available: "2.0.0", action: "uvx swb-one@2.0.0 up", reason: "major" }
  const offered = render({ update: manual })
  assert.match(offered, />uvx swb-one@2\.0\.0 up<\/span>/)
  assert.match(offered, /href="https:\/\/swb\.one\/docs\/updating"[^>]*>Update guide<\/a>/)
  const pinned = render({ update: { ...manual, help_url: "https://swb.one/docs/v1.0/updating" } })
  assert.match(pinned, /href="https:\/\/swb\.one\/docs\/v1\.0\/updating"/)
  assert.doesNotMatch(offered, /<button[^>]*>Update<\/button>/)
  const unknown = render({ update: { ...manual, action: null, help_url: "https://example.test/untrusted" } })
  assert.match(unknown, /href="https:\/\/swb\.one\/docs\/operate#backups-and-upgrades"[^>]*>Update guide<\/a>/)
  assert.doesNotMatch(unknown, /example\.test/)
})

test("formats a manual action using its server message key and literal arguments", () => {
  const manual = {
    ...status,
    available: "2.0.0",
    reason: "major",
    action: "Legacy update action",
    action_key: "server.update.action.run",
    action_args: { command: "uvx swb.one==2.0.0 up" },
  }
  assert.match(render({ update: manual }), />Run uvx swb\.one==2\.0\.0 up\.<\/span>/)
  assert.doesNotMatch(render({ update: manual }), /Legacy update action/)
  assert.match(render({ update: { ...manual, action_key: "server.update.action.future" } }), />Legacy update action<\/span>/)
  assert.match(render({ update: { ...manual, action_args: { command: [] } } }), />Legacy update action<\/span>/)
})

test("polls for the version only while the update is active", () => {
  assert.equal(updateQuery.refetchInterval({ state: { data: status } }), false)
  assert.equal(updateQuery.refetchInterval({ state: { data: { ...status, started: true } } }), 5_000)
})

test("shows a short message when the server reports a failed update", () => {
  const failed = render({ update: { ...status, available: "1.0.1", reason: "rolled_back" } })
  assert.match(failed, /role="alert">Update rolled back<\/span>/)
  assert.doesNotMatch(failed, /rolled_back/)
})

test("uses same-origin GET and a bodyless, CSRF-protected POST and validates both", async (t) => {
  const origin = "https://switchboard.example.test"
  const before = Object.getOwnPropertyDescriptor(globalThis, "location")
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(origin) })
  t.after(() => before ? Object.defineProperty(globalThis, "location", before) : Reflect.deleteProperty(globalThis, "location"))
  const started = { ...status, available: "1.0.1", started: true }
  const replies = [status, started, { ...status, started: "true" }, { ...status, help_url: null }]
  const calls = []
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, `${origin}/api/update`)
    assert.equal(options.credentials, "same-origin")
    assert.equal(options.redirect, "error")
    assert.equal(options.cache, "no-store")
    assert.equal(options.headers.get("Accept"), "application/json")
    assert.equal(options.body, undefined)
    calls.push([options.method, options.headers.get("X-CSRF-Token")])
    assert.ok(replies.length, "Unexpected request")
    return Response.json(replies.shift())
  })
  const client = new QueryClient()
  assert.deepEqual(await client.fetchQuery(updateQuery), status)
  assert.deepEqual(await requestUpdate(session.csrf), started)
  await assert.rejects(requestUpdate(null), /A CSRF token is required/)
  await assert.rejects(client.fetchQuery(updateQuery), /Unexpected server response/)
  await assert.rejects(requestUpdate(session.csrf), /Unexpected server response/)
  assert.deepEqual(calls, [["GET", null], ["POST", session.csrf], ["GET", null], ["POST", session.csrf]])
})
