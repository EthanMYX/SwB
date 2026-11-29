import { defaultLocale, localeCookie, matchLocale, type Locale } from "./locales.js"
import en from "./messages/en.json" with { type: "json" }

export type MessageKey = keyof typeof en
type PluralKey = Extract<MessageKey, `${string}.other`> extends infer Key
  ? Key extends `${infer Base}.other` ? Base : never : never
type Vars = Record<string, string | number>
export type Translate = (key: MessageKey, vars?: Vars) => string
export type ServerMessageFields<Field extends string> = {
  [Key in `${Field}_key`]?: string | null
} & {
  [Key in `${Field}_args`]?: Vars | null
}
export type Translator = Translate & { plural: (key: PluralKey, count: number, vars?: Vars) => string }

type Catalog = Record<string, string | undefined>
const source: Catalog = en
const catalogs: Partial<Record<Locale, Catalog>> = { en }
const catalogLoaders = {
  "zh-Hans": () => import("./messages/zh-Hans.json", { with: { type: "json" } }),
  "zh-Hant": () => import("./messages/zh-Hant.json", { with: { type: "json" } }),
  es: () => import("./messages/es.json", { with: { type: "json" } }),
  fr: () => import("./messages/fr.json", { with: { type: "json" } }),
  de: () => import("./messages/de.json", { with: { type: "json" } }),
  ko: () => import("./messages/ko.json", { with: { type: "json" } }),
  ja: () => import("./messages/ja.json", { with: { type: "json" } }),
}
const pluralRules = new Map<Locale, Intl.PluralRules>()
const translators = new Map<Locale, Translator>()

export async function loadLocale(locale: Locale) {
  if (locale !== "en" && !catalogs[locale]) catalogs[locale] = (await catalogLoaders[locale]()).default
}

function interpolate(message: string, vars?: Vars) {
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    vars && Object.hasOwn(vars, name) ? String(vars[name]) : placeholder)
}

export function formatServerMessage<T extends string | null | undefined>(
  t: Translate, fallback: T, key?: unknown, args?: unknown,
): string | T {
  if (typeof key !== "string" || !Object.hasOwn(source, key)) return fallback
  if (args != null && (typeof args !== "object" || Array.isArray(args))) return fallback
  const vars = args as Vars | undefined
  for (const [, name] of source[key]!.matchAll(/\{(\w+)\}/g)) {
    if (!vars || !Object.hasOwn(vars, name)
      || (typeof vars[name] !== "string" && typeof vars[name] !== "number")) return fallback
  }
  return t(key as MessageKey, vars)
}

function translated(locale: Locale, key: string, vars?: Vars) {
  if (!Object.hasOwn(source, key)) {
    if (!import.meta.env?.PROD) throw new Error(`Missing message key ${key}`)
    return key
  }
  return interpolate((catalogs[locale]?.[key] ?? source[key])!, vars)
}

export function translator(locale: Locale): Translator {
  const cached = translators.get(locale)
  if (cached) return cached
  const t: Translate = (key, vars) => translated(locale, key, vars)
  const bound: Translator = Object.assign(t, {
    plural(key: PluralKey, count: number, vars?: Vars) {
      const other = `${key}.other`
      let rules = pluralRules.get(locale)
      if (!rules) {
        rules = new Intl.PluralRules(locale)
        pluralRules.set(locale, rules)
      }
      const form = `${key}.${rules.select(count)}`
      const variables = { count: formatter(locale).number(count), ...vars }
      const catalog = catalogs[locale]
      if (catalog && Object.hasOwn(catalog, form)) return translated(locale, form, variables)
      if (catalog && Object.hasOwn(catalog, other)) return translated(locale, other, variables)
      const enForm = `${key}.${new Intl.PluralRules(defaultLocale).select(count)}`
      return translated(defaultLocale, Object.hasOwn(source, enForm) ? enForm : other, variables)
    },
  })
  translators.set(locale, bound)
  return bound
}

type DateValue = Date | number | string
function dateValue(value: DateValue) {
  return typeof value === "string" ? new Date(value) : value
}

function createFormatter(locale: Locale) {
  return {
    date: (value: DateValue, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, options).format(dateValue(value)),
    time: (value: DateValue, options: Intl.DateTimeFormatOptions = { timeStyle: "short" }) =>
      new Intl.DateTimeFormat(locale, options).format(dateValue(value)),
    relativeTime: (value: number, unit: Intl.RelativeTimeFormatUnit, options?: Intl.RelativeTimeFormatOptions) =>
      new Intl.RelativeTimeFormat(locale, options).format(value, unit),
    number: (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value),
    list: (values: Iterable<string>, options?: Intl.ListFormatOptions) => new Intl.ListFormat(locale, options).format(values),
  }
}

type Format = ReturnType<typeof createFormatter>
const formatters = new Map<Locale, Format>()

export function formatter(locale: Locale): Format {
  let cached = formatters.get(locale)
  if (!cached) {
    cached = createFormatter(locale)
    formatters.set(locale, cached)
  }
  return cached
}

let activeLocale = defaultLocale
let localeChange = 0
const listeners = new Set<() => void>()

function writeLocale(locale: Locale) {
  const attributes = [`${localeCookie}=${locale}`, "Path=/", "Max-Age=31536000", "SameSite=Lax"]
  if (location.protocol === "https:") attributes.push("Secure")
  document.cookie = attributes.join(`; `)
}

export async function initializeLocale() {
  const url = new URL(window.location.href)
  const explicit = matchLocale(url.searchParams.get("lang"))
  const cookie = document.cookie.split(/;\s*/).find(value => value.startsWith(`${localeCookie}=`))
  const preferred = explicit ?? matchLocale(cookie?.slice(localeCookie.length + 1))
    ?? (navigator.languages ?? [navigator.language]).map(matchLocale).find(locale => locale !== undefined)
    ?? defaultLocale
  if (explicit) {
    writeLocale(explicit)
    url.searchParams.delete("lang")
    window.history.replaceState(window.history.state, "", url)
  }
  activeLocale = await loadLocale(preferred).then(() => preferred, () => defaultLocale)
  document.documentElement.lang = activeLocale
}

export function getLocale() {
  return activeLocale
}

export async function setLocale(locale: Locale) {
  const change = ++localeChange
  await loadLocale(locale)
  if (change !== localeChange) return false
  if (typeof document !== "undefined") {
    writeLocale(locale)
    document.documentElement.lang = locale
  }
  if (activeLocale !== locale) {
    activeLocale = locale
    listeners.forEach(listener => listener())
  }
  return true
}

export function subscribeLocale(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const translate: Translate = (key, vars) => translator(getLocale())(key, vars)
export const format: Format = {
  date: (...args) => formatter(getLocale()).date(...args),
  time: (...args) => formatter(getLocale()).time(...args),
  relativeTime: (...args) => formatter(getLocale()).relativeTime(...args),
  number: (...args) => formatter(getLocale()).number(...args),
  list: (...args) => formatter(getLocale()).list(...args),
}
