import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react"
import { defaultLocale } from "./locales"
import { formatter, getLocale, setLocale, subscribeLocale, translator } from "./runtime"
import type { Locale } from "./locales"

const LocaleContext = createContext<Locale>(defaultLocale)

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => defaultLocale)
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
}

export function useLocale() {
  return { locale: useContext(LocaleContext), setLocale }
}

export function useT() {
  return translator(useContext(LocaleContext))
}

export function useFormat() {
  return formatter(useContext(LocaleContext))
}
