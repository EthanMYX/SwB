import metadata from "../../../src/switchboard/locales/_locales.json" with { type: "json" }

export type Locale = keyof typeof metadata.names
export const locales = metadata.locales as Locale[]
export const defaultLocale = metadata.defaultLocale as Locale
export const localeCookie = metadata.cookie
export const names = metadata.names

export function matchLocale(language?: string | null): Locale | undefined {
  const tag = language?.trim().toLowerCase()
  if (!tag || !/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(tag)) return
  const [primary, scriptOrRegion] = tag.split("-")
  if (primary === "zh") {
    return ["hant", "tw", "hk", "mo"].includes(scriptOrRegion) ? "zh-Hant" : "zh-Hans"
  }
  return locales.find(locale => locale === primary)
}
