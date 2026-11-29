import assert from "node:assert/strict"
import { test } from "node:test"
import { matchLocale } from "../src/i18n/locales.js"
import { formatter, formatServerMessage, translator, type MessageKey } from "../src/i18n/runtime.js"

test("matches supported language tags and Chinese variants", () => {
  for (const tag of ["zh", "zh-CN", "ZH-sg", "zh-Hans-MY"]) assert.equal(matchLocale(tag), "zh-Hans")
  for (const tag of ["zh-TW", "zh-HK", "zh-MO", "zh-Hant-TW"]) assert.equal(matchLocale(tag), "zh-Hant")
  assert.equal(matchLocale("de-DE"), "de")
  assert.equal(matchLocale("fr-CA"), "fr")
  assert.equal(matchLocale("pt-BR"), undefined)
})

test("interpolates message values verbatim and rejects unknown keys", () => {
  const t = translator("en")
  assert.equal(t("common.copyTitle", { title: "Example {title} & $&" }), "Copy Example {title} & $&")
  assert.throws(() => t("invalid.key" as MessageKey), /Missing message key invalid\.key/)
})

test("server messages use known catalog keys and safely fall back", () => {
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
