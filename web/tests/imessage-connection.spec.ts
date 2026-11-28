import { expect, test } from "@playwright/test"

test("iMessage shows its Mac and saves owner handles", async ({ page }, testInfo) => {
  const endpoint = "/api/connections/imessage"
  const csrf = "fixture-csrf"
  const details = { companion_name: "Studio Mac", last_message_at: 1768478400, default_target: "claude", handles: ["+12025550123"] }
  await page.route("**/auth/session", route => route.fulfill({
    json: { signed_in: true, via: "access", csrf, methods: { passkeys: 0, oidc: null, access: true } },
  }))
  await page.route("**/auth/passkeys", route => route.fulfill({ json: [] }))
  await page.route("**/api/**", route => {
    const req = route.request()
    const { pathname } = new URL(req.url())
    if (pathname === endpoint) return route.fulfill({ json: { platform: "imessage", state: "connected", block: "imessage", details } })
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
  await expect(page.getByText("Answers here")).toBeVisible()
  const handles = page.getByRole("textbox", { name: "Owner handles" })
  await expect(handles).toHaveValue("+12025550123")
  await handles.fill("OWNER@EXAMPLE.TEST, +12025550123")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(handles).toHaveValue("owner@example.test\n+12025550123")
  await page.screenshot({ path: testInfo.outputPath("imessage-connection.png"), animations: "disabled" })
})
