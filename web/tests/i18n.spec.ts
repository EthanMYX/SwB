import { expect, test, type Page } from "@playwright/test"
import glossary from "../../docs/i18n/glossary.json" with { type: "json" }
import en from "../src/i18n/messages/en.json" with { type: "json" }
import ja from "../src/i18n/messages/ja.json" with { type: "json" }

const sizes = [{ width: 390, height: 844 }, { width: 1440, height: 900 }]
const japaneseCatalog = /\/app-assets\/assets\/ja-[\w-]+\.js$/
const themes = ["light", "dark"] as const
const pages = [
  ["sign-in", "/login", "main form"],
  ["overview", "/", "#projects > li"],
  ["connections", "/connections/slack", "section[aria-labelledby=connection-modes] tbody tr"],
  ["inbox", "/inbox", "section[aria-labelledby=conversations] tbody tr"],
  ["agents", "/agents", "#registered-agents"],
  ["memory", "/memory", "#memory-notes-heading"],
  ["audit", "/audit", "main tbody tr"],
  ["settings", "/settings", "#settings-appearance"],
  ["about", "/about", "#about-open-source"],
  ["tokens", "/tokens", "#stored-tokens"],
] as const

async function signInFixture(page: Page) {
  await page.route("**/auth/session", route => route.fulfill({
    json: { signed_in: false, via: null, csrf: null, methods: { passkeys: 0, oidc: null, access: false, setup: true } },
  }))
}

function layoutIssues() {
  const root = document.scrollingElement!
  const width = root.clientWidth
  const styles = new Map<Element, CSSStyleDeclaration>()
  const visibility = new Map<Element, boolean>()
  function styleOf(element: Element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element))
    return styles.get(element)!
  }
  function isVisible(element: Element): boolean {
    const cached = visibility.get(element)
    if (cached !== undefined) return cached
    const style = styleOf(element)
    const visible = style.display !== "none" && style.visibility === "visible" && style.opacity !== "0"
      && style.clipPath === "none" && !(style.position === "absolute" && style.clip !== "auto")
      && (!element.parentElement || isVisible(element.parentElement))
    visibility.set(element, visible)
    return visible
  }
  function isTruncated(element: Element) {
    const style = styleOf(element)
    return style.overflowX === "hidden" && style.textOverflow === "ellipsis"
  }
  const clipped = Array.from(document.querySelectorAll<HTMLElement>("main *")).flatMap(element => {
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height || !isVisible(element)) return []
    let { left, right } = rect
    for (let ancestor = element.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
      if (styleOf(ancestor).overflowX === "visible") continue
      const bounds = ancestor.getBoundingClientRect()
      left = Math.max(left, bounds.left)
      right = Math.min(right, bounds.right)
    }
    if (right <= left || (left >= -0.5 && right <= width + 0.5)) return []
    return [{ tag: element.tagName, text: element.textContent?.trim().slice(0, 80), left, right }]
  })
  const range = document.createRange()
  const overflowingText = Array.from(document.querySelectorAll<HTMLElement>("body *")).flatMap(element => {
    const consoleNav = element.closest("[data-console-nav]")
    if (!element.clientWidth || (!consoleNav && element.scrollWidth <= element.clientWidth + 1)
        || !isVisible(element) || (!consoleNav && isTruncated(element))) return []
    const text = (element.matches("th, td") ? element.textContent : Array.from(element.childNodes)
      .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join("")).trim()
    if (!text) return []
    let width = element.clientWidth
    let contentWidth = element.scrollWidth
    if (consoleNav) {
      range.selectNodeContents(element)
      width = element.getBoundingClientRect().width
      contentWidth = range.getBoundingClientRect().width
      if (contentWidth <= width) return []
    }
    return [{ tag: element.tagName, text, width, contentWidth }]
  })
  const overlappingCells: [string, string][] = []
  const splitHeaders: string[] = []
  for (const row of document.querySelectorAll<HTMLTableRowElement>("tr")) {
    if (!isVisible(row)) continue
    const cells = Array.from(row.cells, cell => {
      const fragments: { left: number; right: number; top: number; bottom: number }[] = []
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        const parent = node.parentElement!
        const text = node.textContent ?? ""
        if (!text.trim() || !isVisible(parent)) continue
        range.selectNodeContents(node)
        const clip = isTruncated(parent) ? parent.getBoundingClientRect() : null
        for (const { left, right, top, bottom } of range.getClientRects()) {
          const start = clip ? Math.max(left, clip.left) : left
          const end = clip ? Math.min(right, clip.right) : right
          if (end > start) fragments.push({ left: start, right: end, top, bottom })
        }
        if (cell.tagName !== "TH") continue
        for (const word of text.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]+/gu)) {
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          if (range.getClientRects().length > 1) splitHeaders.push(word[0])
        }
      }
      return { text: cell.textContent?.trim().slice(0, 80) ?? "", fragments }
    })
    for (const [index, cell] of cells.entries()) {
      for (const other of cells.slice(index + 1)) {
        if (cell.fragments.some(a => other.fragments.some(b =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1))) {
          overlappingCells.push([cell.text, other.text])
        }
      }
    }
  }
  return { width, scrollWidth: root.scrollWidth, clipped, overflowingText, overlappingCells, splitHeaders }
}

for (const locale of glossary.locales) {
  for (const size of sizes) {
    test(`${locale} at ${size.width}px in light and dark`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({
        baseURL, viewport: size, locale, timezoneId: "UTC", reducedMotion: "reduce",
        extraHTTPHeaders: { "cf-access-jwt-assertion": "channel-mode-fixture" },
      })
      try {
        await context.addInitScript(() => localStorage.setItem("swb-theme", "light"))
        const page = await context.newPage()
        for (const [name, path, ready] of pages) {
          await test.step(name, async () => {
            if (name === "sign-in") await signInFixture(page)
            const response = await page.goto(`${path}?lang=${locale}`)
            expect(response?.ok()).toBe(true)
            await expect(page.locator("html")).toHaveAttribute("lang", locale)
            await expect(page.locator(ready).first()).toBeVisible()
            await expect(page.locator("main [role=alert]")).toHaveCount(0)
            await page.evaluate(() => document.fonts.ready)
            for (const theme of themes) {
              await page.evaluate(theme => window.swbTheme!.set(theme), theme)
              await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
              const { width, scrollWidth, clipped, overflowingText, overlappingCells, splitHeaders } = await page.evaluate(layoutIssues)
              expect.soft(scrollWidth, `${name} root width in ${theme}`).toBeLessThanOrEqual(width)
              expect.soft(clipped, `${name} visible elements in ${theme}`).toEqual([])
              expect.soft(overflowingText, `${name} overflowing text in ${theme}`).toEqual([])
              expect.soft(overlappingCells, `${name} overlapping table cells in ${theme}`).toEqual([])
              expect.soft(splitHeaders, `${name} split CJK table headers in ${theme}`).toEqual([])
              await page.screenshot({
                path: `test-results/i18n/${name}-${locale}-${size.width}-${theme}.png`,
                animations: "disabled",
              })
            }
            if (name === "sign-in") await page.unroute("**/auth/session")
          })
        }
      } finally {
        await context.close()
      }
    })
  }
}

test("selects Japanese on the mobile console without reloading and remembers it", async ({ page, context }) => {
  await page.setViewportSize(sizes[0])
  await page.setExtraHTTPHeaders({ "cf-access-jwt-assertion": "channel-mode-fixture" })
  await page.goto("/settings?lang=en")
  const root = page.locator("html")
  await expect(root).toHaveAttribute("lang", "en")
  await root.evaluate(element => { element.dataset.languageSwitchFixture = "same-document" })
  await page.getByRole("button", { name: en["common.language"] }).click()
  const japanese = page.getByRole("menuitemradio", { name: glossary.names.ja })
  await expect(japanese).toBeVisible()
  await expect(page.getByRole("menuitemradio", { name: glossary.names.en })).toBeChecked()
  const catalogReady = Promise.withResolvers<void>()
  await page.route(japaneseCatalog, async route => {
    await catalogReady.promise
    await route.continue()
  }, { times: 1 })
  const catalogRequested = page.waitForRequest(japaneseCatalog)
  const saved = page.waitForResponse(response => response.url().endsWith("/api/settings/locale"))
  try {
    await japanese.click()
    await catalogRequested
    await expect(root).toHaveAttribute("lang", "en")
    await expect(page.getByRole("button", { name: en["common.language"] })).toBeVisible()
  } finally {
    catalogReady.resolve()
  }
  const response = await saved
  expect(response.status()).toBe(204)
  expect(response.request().postDataJSON()).toEqual({ locale: "ja" })
  expect(await response.request().headerValue("x-csrf-token")).toBeTruthy()
  await expect(root).toHaveAttribute("lang", "ja")
  await expect(page.getByRole("button", { name: ja["common.language"] })).toBeVisible()
  await expect(root).toHaveAttribute("data-language-switch-fixture", "same-document")
  expect(await context.cookies()).toContainEqual(expect.objectContaining({
    name: glossary.cookie, value: "ja", path: "/", sameSite: "Lax",
  }))
  await page.reload()
  await expect(root).toHaveAttribute("lang", "ja")
})

test("waits for the chosen catalog before the first render", async ({ page }) => {
  await signInFixture(page)
  const catalogReady = Promise.withResolvers<void>()
  await page.route(japaneseCatalog, async route => {
    await catalogReady.promise
    await route.continue()
  })
  const catalogRequested = page.waitForRequest(japaneseCatalog)
  try {
    await page.goto("/login?lang=ja", { waitUntil: "commit" })
    await catalogRequested
    await expect(page.locator("#root")).toBeEmpty()
  } finally {
    catalogReady.resolve()
  }
  await expect(page.getByRole("button", { name: ja["common.language"] })).toBeVisible()
})

test("renders structured token names and actors with legacy fallbacks", async ({ page }) => {
  await page.setViewportSize(sizes[1])
  await page.setExtraHTTPHeaders({ "cf-access-jwt-assertion": "channel-mode-fixture" })
  const pending = { kind: "claude", used_by: [], requested_at: null, expires_at: null }
  const saved = { kind: "generic", used_by: [], added_at: null, revoke_id: null }
  await page.route("**/api/tokens", route => route.fulfill({
    json: {
      waiting: [
        {
          ...pending, id: "routine:release", label: "release", used_by: ["release-team"],
          name: "Legacy routine fallback", name_key: "tokens.credential.routineToken", name_args: { platform: "Claude" },
          asked_by: "Legacy actor fallback", asked_by_key: "inbox.you", asked_by_args: {},
        },
        { ...pending, id: "routine:legacy", name: "Old routine", label: "legacy", asked_by: "you" },
      ],
      stored: [
        {
          ...saved, id: "credential:SLACK_TOKEN", label: "SLACK_TOKEN",
          name: "Legacy token fallback", name_key: "tokens.credential.platformToken", name_args: { platform: "Slack" },
          added_by: "Legacy actor fallback", added_by_key: "inbox.you", added_by_args: {},
        },
        {
          ...saved, id: "credential:OLD_TOKEN", name: "Old token", label: "OLD_TOKEN",
          added_by: "external-bot", added_by_key: "unknown.actor",
        },
      ],
    },
  }))
  await page.goto("/tokens?lang=en")

  const waiting = page.getByRole("region", { name: en["tokens.requests.heading"] })
  await expect(waiting.getByRole("listitem").filter({ hasText: "Claude routine token, release" })).toContainText("Asked by you for release-team")
  await expect(waiting.getByRole("listitem").filter({ hasText: "Old routine, legacy" })).toContainText("Asked by You")
  const stored = page.getByRole("row", { name: /Slack token, SLACK_TOKEN/ })
  await expect(stored.getByText("you", { exact: true })).toBeVisible()
  await expect(stored.getByText("Added by you", { exact: true })).toHaveCount(1)
  await expect(page.getByRole("row", { name: /Old token, OLD_TOKEN/ }).getByText("external-bot", { exact: true })).toBeVisible()
})

test.describe("browser locale", () => {
  test.use({ locale: "de" })

  test("prefers German on a fresh sign-in and remembers an explicit query choice", async ({ page, context }) => {
    await signInFixture(page)
    await page.goto("/login")
    const root = page.locator("html")
    await expect(root).toHaveAttribute("lang", "de")
    expect((await context.cookies()).some(cookie => cookie.name === glossary.cookie)).toBe(false)
    await page.goto("/login?lang=zh-HK&next=%2Finbox")
    await expect(root).toHaveAttribute("lang", "zh-Hant")
    await expect(page).toHaveURL(/\/login\?next=%2Finbox$/)
    await page.goto("/login")
    await expect(root).toHaveAttribute("lang", "zh-Hant")
  })
})
