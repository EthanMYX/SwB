import { expect, test } from "@playwright/test"
import type { ChatRoutingBlock } from "../src/lib/chat-routing"

test("iMessage shows its Mac and saves owner handles", async ({ page }, testInfo) => {
  const endpoint = "/api/connections/imessage"
  const csrf = "fixture-csrf"
  const details = { companion_name: "Studio Mac", last_message_at: 1768478400, handles: ["+12025550123"] }
  const claude = { slug: "claude", name: "Claude", kind: "agent" }
  const block: ChatRoutingBlock = {
    block: "imessage", title: "iMessage",
    caps: {
      dm: true, groups: false, threads: false, mentions: false, native_commands: null, edit: false, reactions: false,
      attachments_in: false, attachments_out: false, typing: false, persona: false, owner_only: true,
      max_text: 8000, direct_only: true,
    },
    spaces: [{ space: "owner", main: null, chats: [{ chat: "+12025550123", name: "Owner phone", dm: true, use: "assistant", main: null }] }],
  }
  await page.route("**/auth/session", route => route.fulfill({
    json: { signed_in: true, via: "access", csrf, methods: { passkeys: 0, oidc: null, access: true } },
  }))
  await page.route("**/auth/passkeys", route => route.fulfill({ json: [] }))
  await page.route("**/api/**", route => {
    const req = route.request()
    const { pathname } = new URL(req.url())
    if (pathname === endpoint) return route.fulfill({ json: { platform: "imessage", state: "connected", block: "imessage", details } })
    if (pathname === "/api/chat-routing") {
      if (req.method() === "GET") return route.fulfill({ json: { blocks: [block], targets: [claude] } })
      expect(req.method()).toBe("PUT")
      expect(req.headers()["x-csrf-token"]).toBe(csrf)
      expect(req.postDataJSON()).toEqual({ block: "imessage", space: "owner", chat: "", target: "claude" })
      block.spaces[0].main = { target: "claude", name: "Claude", level: "space" }
      return route.fulfill({ json: block })
    }
    if (pathname === `${endpoint}/handles`) {
      expect(req.method()).toBe("PATCH")
      expect(req.headers()["x-csrf-token"]).toBe(csrf)
      expect(req.postDataJSON()).toEqual({ handles: ["OWNER@EXAMPLE.TEST", "+12025550123"] })
      details.handles = ["owner@example.test", "+12025550123"]
      return route.fulfill({ json: { handles: details.handles } })
    }
    if (pathname === "/api/companions") return route.fulfill({ json: { companions: [] } })
    return route.fulfill({ status: 404, json: { error: "not_found" } })
  })

  await page.goto("/settings")
  await page.getByRole("link", { name: "iMessage Connected" }).click()
  await expect(page).toHaveURL(/\/connections\/imessage$/)
  await expect(page.getByRole("heading", { name: "iMessage" })).toBeVisible()
  await expect(page.getByText("Studio Mac")).toBeVisible()
  await expect(page.getByText("Last message")).toBeVisible()
  const answers = page.getByRole("button", { name: "Answers here" })
  await expect(answers).toHaveText("Default agent")
  await expect(page.getByRole("button", { name: "Answers here in Owner phone" })).toHaveCount(0)
  await answers.click()
  await page.getByRole("menuitemradio", { name: "Claude" }).click()
  await expect(answers).toHaveText("Claude")
  const handles = page.getByRole("textbox", { name: "Owner handles" })
  await expect(handles).toHaveValue("+12025550123")
  await handles.fill("OWNER@EXAMPLE.TEST, +12025550123")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(handles).toHaveValue("owner@example.test\n+12025550123")
  await page.screenshot({ path: testInfo.outputPath("imessage-connection.png"), animations: "disabled" })
})
