import { expect, test } from "@playwright/test"

test("Feishu / Lark shows the request URL and saves credentials in the owner console", async ({ context, page }, testInfo) => {
  const csrf = "fixture-csrf"
  const requestUrl = "https://swb.example.test/lark/example/events"
  const fields = {
    app_id: "cli_fixture",
    app_secret: "fake-app-secret",
    verification_token: "fake-verification-token",
    encrypt_key: "fake-encrypt-key",
  }
  let saved = false
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.route("**/auth/session", route => route.fulfill({
    json: { signed_in: true, via: "access", csrf, methods: { passkeys: 0, oidc: null, access: true } },
  }))
  await page.route("**/api/connections/lark?block=example", route => route.fulfill({
    json: { platform: "lark", state: "disconnected", block: "example",
      details: { domain: "lark", request_url: requestUrl, credentials_saved: saved, request_verified: saved,
        bot_name: null, owner_ids: [], seen_chats: [] } },
  }))
  await page.route("**/api/connections/lark/credentials?block=example", route => {
    const request = route.request()
    expect(request.method()).toBe("POST")
    expect(request.headers()["x-csrf-token"]).toBe(csrf)
    expect(request.postDataJSON()).toEqual(fields)
    saved = true
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto("/connections/lark?block=example")
  await expect(page.getByRole("heading", { name: "Feishu / Lark" })).toBeVisible()
  await expect(page.getByText(requestUrl)).toBeVisible()
  await page.getByRole("button", { name: "Copy Request URL" }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(requestUrl)
  const appId = page.getByLabel("App ID", { exact: true })
  const appSecret = page.getByLabel("App Secret", { exact: true })
  const token = page.getByLabel("Verification Token", { exact: true })
  const key = page.getByLabel("Encrypt Key", { exact: true })
  for (const protectedField of [appSecret, token, key]) await expect(protectedField).toHaveAttribute("type", "password")
  await page.screenshot({ path: testInfo.outputPath("lark-credentials.png"), animations: "disabled" })
  await appId.fill(fields.app_id)
  await appSecret.fill(fields.app_secret)
  await token.fill(fields.verification_token)
  await key.fill(fields.encrypt_key)
  await page.getByRole("button", { name: "Save credentials" }).click()
  await expect(page.getByRole("status")).toHaveText("Request URL verified")
  await page.getByRole("button", { name: "Replace credentials" }).click()
  for (const field of [appId, appSecret, token, key]) await expect(field).toHaveValue("")
})
