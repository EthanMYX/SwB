import { expect, test, type Page } from "@playwright/test"

const repo = "https://github.com/ZhehanZhang/SwB"
const githubUrl = `${repo}/issues/new?template=bug_report.yml&title=Slack+replies+stop`
const preview = ["SwB 1.1.1", "Install uvx", "OS macOS 15.2 (Python 3.13.1)", "Deployment tunnel", "", "Log tail", "slack intake reconnect"].join("\n")
const full = `${preview}\nslack intake reconnect 2\nslack intake reconnect 3`
const fields = { version: "1.1.1", install_method: "uvx", os: "macOS 15.2 (Python 3.13.1)", deployment: "tunnel", agent: "" }
const drafts = [
  {
    id: "ir_slack", agent: "claude-code", created_at: Date.now() / 1_000 - 600, notice: "slack:intake",
    title: "Slack replies stop after reconnect", summary: "Replies stop after the Slack socket reconnects.",
    what_happened: "Agent replies stay in the outbox.", expected: "Replies post to the thread.",
    steps: "Restart the Slack block and send a message.", notes: "",
  },
  {
    id: "ir_memory", agent: "codex", created_at: Date.now() / 1_000 - 7_200, notice: null,
    title: "Memory search returns stale notes", summary: "", what_happened: "", expected: "", steps: "", notes: "",
  },
]

async function mock(page: Page, { trimmed = false } = {}) {
  const calls = { gets: [] as string[], posts: [] as Record<string, unknown>[], closed: [] as string[] }
  let list = [...drafts]
  await page.route("**/api/issue-report**", async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === "GET" && url.pathname === "/api/issue-report") {
      calls.gets.push(url.search)
      return route.fulfill({ json: { repo_url: repo, diagnostics: { text: preview, fields }, drafts: list } })
    }
    if (url.pathname === "/api/issue-report/url") {
      const { notice: _notice, draft_id: _draft, ...sent } = request.postDataJSON() as Record<string, string>
      calls.posts.push(request.postDataJSON() as Record<string, unknown>)
      return route.fulfill({ json: { url: githubUrl, trimmed, diagnostics: full, fields: sent } })
    }
    const closed = url.pathname.match(/^\/api\/issue-report\/drafts\/([^/]+)\/close$/)?.[1]
    if (closed && request.method() === "POST") {
      calls.closed.push(closed)
      list = list.filter(item => item.id !== closed)
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ status: 404, json: { error: "not_found" } })
  })
  await page.context().route("https://github.com/**", route => route.fulfill({ contentType: "text/html", body: "<title>GitHub</title>" }))
  return calls
}

function dialog(page: Page) {
  return page.getByRole("dialog", { name: "Report an issue" })
}

test("Settings opens a draft, edits it and opens it on GitHub", async ({ page }) => {
  const calls = await mock(page)
  await page.goto("/settings")
  await page.getByRole("button", { name: "Report an issue", exact: true }).click()
  const report = dialog(page)
  await expect(report).toBeVisible()
  await expect(report.getByRole("button", { name: /^Slack replies stop/ })).toHaveAttribute("aria-pressed", "true")
  await expect(report.getByRole("button", { name: /^Memory search/ })).toHaveAttribute("aria-pressed", "false")
  await expect(report.getByRole("textbox", { name: "Title" })).toHaveValue(drafts[0].title)
  await expect(report.getByRole("textbox", { name: "What you expected" })).toHaveValue(drafts[0].expected)
  await expect(report.getByRole("region", { name: "Diagnostics" }).locator("pre")).toHaveText(preview)
  expect(calls.gets).toContain("?notice=slack%3Aintake")

  await report.getByRole("textbox", { name: "Title" }).fill("Slack replies stop after a socket reconnect")
  const popup = page.context().waitForEvent("page")
  await report.getByRole("button", { name: "Open on GitHub" }).click()
  const github = await popup
  await github.waitForURL(githubUrl)
  expect(await github.evaluate(() => window.opener)).toBeNull()
  expect(calls.posts).toEqual([{
    ...Object.fromEntries(Object.entries(drafts[0]).filter(([key]) => !["id", "agent", "created_at", "notice"].includes(key))),
    title: "Slack replies stop after a socket reconnect", notice: "slack:intake", draft_id: "ir_slack",
  }])
  await expect.poll(() => calls.closed).toEqual(["ir_slack"])
  await expect(report).toBeHidden()
})

test("a new report starts blank and a draft can be dismissed", async ({ page }) => {
  const calls = await mock(page)
  await page.goto("/settings")
  await page.getByRole("button", { name: "Report an issue", exact: true }).click()
  const report = dialog(page)
  await report.getByRole("button", { name: "New report" }).click()
  await expect(report.getByRole("textbox", { name: "Title" })).toHaveValue("")
  await expect(report.getByRole("button", { name: "Open on GitHub" })).toBeDisabled()
  await report.getByRole("button", { name: `Dismiss ${drafts[1].title}` }).click()
  await expect.poll(() => calls.closed).toEqual(["ir_memory"])
  await expect(report.getByRole("button", { name: /^Memory search/ })).toHaveCount(0)
  await report.getByRole("textbox", { name: "Title" }).fill("Console crashes on About")
  await expect(report.getByRole("button", { name: "Open on GitHub" })).toBeEnabled()
})

test("a trimmed report offers the full diagnostics", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await mock(page, { trimmed: true })
  await page.goto("/settings")
  await page.getByRole("button", { name: "Report an issue", exact: true }).click()
  const report = dialog(page)
  await expect(report.getByRole("button", { name: "Copy diagnostics" })).toHaveCount(0)
  const popup = page.context().waitForEvent("page")
  await report.getByRole("button", { name: "Open on GitHub" }).click()
  await (await popup).waitForURL(githubUrl)
  await page.bringToFront()
  await expect(report.getByRole("region", { name: "Diagnostics" }).locator("pre")).toHaveText(full)
  await report.getByRole("button", { name: "Copy diagnostics" }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(full)
})

test("an agent review link opens its draft", async ({ page }) => {
  await mock(page)
  await page.goto("/settings?report=ir_memory")
  const report = dialog(page)
  await expect(report.getByRole("button", { name: /^Memory search/ })).toHaveAttribute("aria-pressed", "true")
  await expect(report.getByRole("textbox", { name: "Title" })).toHaveValue(drafts[1].title)
  await expect(page).toHaveURL(/\/settings$/)
})
