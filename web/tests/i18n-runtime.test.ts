import assert from "node:assert/strict"
import { test } from "node:test"
import localeTags from "../../tests/fixtures/locale-tags.json" with { type: "json" }
import { defaultLocale, matchLocale } from "../src/i18n/locales.js"
import { formatter, formatServerMessage, loadLocale, translator, type MessageKey } from "../src/i18n/runtime.js"

test("matches the same locale tags as the server", () => {
  for (const [tag, expected] of localeTags) {
    const matched = matchLocale(tag)
    assert.equal(matched, expected ?? undefined, JSON.stringify(tag))
    assert.equal(matched ?? defaultLocale, expected ?? "en", JSON.stringify(tag))
  }
})

test("interpolates message values verbatim and rejects unknown keys", () => {
  const t = translator("en")
  assert.equal(t("common.copyTitle", { title: "Example {title} & $&" }), "Copy Example {title} & $&")
  assert.throws(() => t("invalid.key" as MessageKey), /Missing message key invalid\.key/)
})

test("server messages use known catalog keys and safely fall back", async () => {
  await loadLocale("fr")
  const t = translator("fr")
  const key = "server.inbox.title.wake"
  const fallback = "Wake: claude-routine"
  const args = { agent: "claude-routine" }
  assert.equal(formatServerMessage(t, fallback, key, args), "Réveil pour claude-routine")
  assert.equal(formatServerMessage(t, fallback, "future.message", args), fallback)
  assert.equal(formatServerMessage(t, fallback, "__proto__", args), fallback)
  assert.equal(formatServerMessage(t, fallback), fallback)
  assert.equal(formatServerMessage(t, fallback, key, {}), fallback)
  assert.equal(formatServerMessage(t, fallback, key, { agent: ["claude-routine"] }), fallback)
  assert.equal(formatServerMessage(t, null, "future.message"), null)
})

test("selects a plural form and formats the count for the active locale", () => {
  const t = translator("en")
  assert.equal(t.plural("about.blocks.enabled", 1), "1 enabled block")
  assert.equal(t.plural("about.blocks.enabled", 2), "2 enabled blocks")
  const de = formatter("de")
  assert.equal(de.number(1.5), "1,5")
  assert.equal(de.date(Date.UTC(2026, 0, 2), { dateStyle: "short", timeZone: "UTC" }), "02.01.26")
  assert.equal(de.list(["a", "b"]), new Intl.ListFormat("de").format(["a", "b"]))
  assert.equal(de.relativeTime(-1, "day", { numeric: "auto" }), new Intl.RelativeTimeFormat("de", { numeric: "auto" }).format(-1, "day"))
})
