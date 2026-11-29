import glossary from "../../../docs/i18n/glossary.json" with { type: "json" }

export type Locale = keyof typeof glossary.names
export const locales = glossary.locales as Locale[]
export const defaultLocale = glossary.defaultLocale as Locale
export const localeCookie = glossary.cookie
export const names = glossary.names

export function matchLocale(language?: string | null): Locale | undefined {
  const parts = language?.trim().toLowerCase().split("-") ?? []
  const [primary, scriptOrRegion] = parts
  if (primary === "zh") {
    return ["hant", "tw", "hk", "mo"].includes(scriptOrRegion) ? "zh-Hant" : "zh-Hans"
  }
  return locales.find(locale => locale === primary)
}
