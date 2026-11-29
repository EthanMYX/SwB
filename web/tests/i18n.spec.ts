import { expect, test, type Page } from "@playwright/test"
import glossary from "../../docs/i18n/glossary.json" with { type: "json" }
import en from "../src/i18n/messages/en.json" with { type: "json" }

const sizes = [{ width: 390, height: 844 }, { width: 1440, height: 900 }]
const themes = ["light", "dark"] as const
const pages = [
  ["sign-in", "/login", "main form"],
  ["overview", "/", "#projects > li"],
  ["connections", "/connections/slack", "#slack-workspaces"],
  ["inbox", "/inbox", "#conversations"],
  ["agents", "/agents", "#registered-agents"],
  ["settings", "/settings", "#settings-appearance"],
  ["about", "/about", "#about-open-source"],
  ["tokens", "/tokens", "#stored-tokens"],
] as const

async function signInFixture(page: Page) {
  await page.route("**/auth/session", route => route.fulfill({
    json: { signed_in: false, via: null, csrf: null, methods: { passkeys: 0, oidc: null, access: false, setup: true } },
  }))
}

function viewportBounds() {
  const root = document.scrollingElement!
  const width = root.clientWidth
  const clipped = Array.from(document.querySelectorAll<HTMLElement>("main *")).flatMap(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    if (!rect.width || !rect.height || style.visibility !== "visible" || style.clipPath !== "none"
        || (style.position === "absolute" && style.clip !== "auto")) return []
    let { left, right } = rect
    for (let ancestor = element.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).overflowX === "visible") continue
      const bounds = ancestor.getBoundingClientRect()
      left = Math.max(left, bounds.left)
      right = Math.min(right, bounds.right)
    }
    if (right <= left || (left >= -0.5 && right <= width + 0.5)) return []
    return [{ tag: element.tagName, text: element.textContent?.trim().slice(0, 80), left, right }]
  })
  return { width, scrollWidth: root.scrollWidth, clipped }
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
              const { width, scrollWidth, clipped } = await page.evaluate(viewportBounds)
              expect.soft(scrollWidth, `${name} root width in ${theme}`).toBeLessThanOrEqual(width)
              expect.soft(clipped, `${name} visible elements in ${theme}`).toEqual([])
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
  await japanese.click()
  await expect(root).toHaveAttribute("lang", "ja")
  await expect(root).toHaveAttribute("data-language-switch-fixture", "same-document")
  expect(await context.cookies()).toContainEqual(expect.objectContaining({
    name: glossary.cookie, value: "ja", path: "/", sameSite: "Lax",
  }))
  await page.reload()
  await expect(root).toHaveAttribute("lang", "ja")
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
