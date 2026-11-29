import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { createServer } from "vite"

const project = {
  slug: "demo", scope: "project:demo", name: "Configured Project", archived: false, created_at: null,
  turn_cap: 8, memory_count: 1, open_count: 1,
}
const endpoint = (id, label, fields = {}) => ({ id, label, kind: id, short_label: null, detail: null, ...fields })
const actor = endpoint("config", "Legacy author", { label_key: "server.board.config", label_args: {} })
const source = endpoint("slack", "Legacy source", {
  label_key: "server.board.directMessages", label_args: {}, short_label: "Legacy short label",
  short_label_key: "server.board.directMessagesShort", short_label_args: {},
})
const agent = endpoint("capy", "Legacy agent", {
  label_key: "server.display.captain", label_args: {}, role: "Legacy role", role_key: "server.board.role.captain", role_args: {},
  by: actor, at: null, state: "on", state_key: "project.routeStatus.failed", state_args: {},
})
let server
let OverviewPage
let ProjectPage

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, watch: null, ws: false },
    appType: "custom",
  })
  ;({ OverviewPage } = await server.ssrLoadModule("/src/pages/overview.tsx"))
  ;({ ProjectPage } = await server.ssrLoadModule("/src/pages/project.tsx"))
})
after(() => server?.close())

function render(Page, queryKey, data, path = "/") {
  const client = new QueryClient()
  client.setQueryData(queryKey, data)
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(MemoryRouter, { initialEntries: [path] },
      createElement(Routes, null, createElement(Route, {
        path: path === "/" ? "/" : "/projects/:slug", element: createElement(Page),
      })))))
}

test("renders board labels, roles, tooltips, and lamp descriptions with legacy fallbacks", () => {
  const board = {
    runtime: { mcp_url: null, online: false, host: "host.test", version: null, uptime_seconds: 0 },
    projects: [{
      ...project,
      sources: [source, endpoint("github", "Legacy count", {
        label_key: "server.board.repoCount.other", label_args: { count: 2 }, detail: "owner/repo",
      })],
      agents: [agent],
    }],
    unassigned: [
      endpoint("codex", "Configured Agent", { detail: "Legacy session state", detail_key: "server.board.session.blocked", detail_args: {} }),
      endpoint("gemini", "Future label fallback", { label_key: "server.board.future" }),
    ],
  }
  const html = render(OverviewPage, ["board"], board)
  assert.match(html, />direct messages<\/span>/)
  assert.match(html, />DMs<\/span>/)
  assert.match(html, />2 repos<\/span>/)
  assert.match(html, />captain<\/span>/)
  assert.match(html, /title="Captain">Captain<\/span>/)
  assert.match(html, /aria-label="Failed"/)
  assert.match(html, /title="blocked"/)
  assert.doesNotMatch(html, /Legacy/)
  for (const text of ["Configured Agent", "Configured Project", "Future label fallback", "owner/repo", "Config"]) {
    assert.ok(html.includes(text), text)
  }

  const old = render(OverviewPage, ["board"], {
    ...board, projects: [{ ...project, sources: [{ ...source, label_key: undefined, short_label_key: undefined }],
      agents: [{ ...agent, state_key: undefined }] }],
  })
  assert.match(old, />Legacy source<\/span>/)
  assert.match(old, />Legacy short label<\/span>/)
  assert.match(old, /aria-label="Available"/)
})

test("renders project delivery, history, conversation titles, and actors from board metadata", () => {
  const data = {
    project, claude_project: null,
    routes: [{
      id: "1", from: source, to: agent, by: actor, at: null, direction: "route", state: "on",
      delivery: "Legacy delivery", delivery_key: "server.board.slackListen", delivery_args: {},
    }],
    history: [{
      id: 1, at: null, action: "reply", by: actor, outcome: "ok", destination: "Legacy destination",
      destination_key: "server.board.block.claudeRoutines", destination_args: {},
    }],
    conversations: [
      { handle: "h_generated", title: "Legacy title", title_key: "server.inbox.title.webhookEvent", title_args: {}, endpoint: agent, at: null },
      { handle: "h_configured", title: "Configured conversation", endpoint: agent, at: null },
    ],
    memory: [{ id: "1", key: "memory key", title: "Configured memory", by: actor, updated_at: null }],
  }
  const html = render(ProjectPage, ["board", "project", project.slug], data, "/projects/demo")
  const deliveries = html.match(/title="Slack listen mode"/g)
  assert.equal(deliveries?.length, 2)
  assert.match(html, /Replied on Claude routines/)
  assert.match(html, />Webhook event<\/div>/)
  assert.match(html, />Configured conversation<\/div>/)
  assert.match(html, /title="Configured memory"/)
  assert.match(html, />Config<\/span>/)
  assert.doesNotMatch(html, /Legacy/)
})
