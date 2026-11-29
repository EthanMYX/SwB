import { selectDocsLocale } from "../lib/console-docs.ts"
import de from "./messages/de.json" with { type: "json" }
import en from "./messages/en.json" with { type: "json" }
import es from "./messages/es.json" with { type: "json" }
import fr from "./messages/fr.json" with { type: "json" }
import ja from "./messages/ja.json" with { type: "json" }
import ko from "./messages/ko.json" with { type: "json" }
import zhHans from "./messages/zh-Hans.json" with { type: "json" }
import zhHant from "./messages/zh-Hant.json" with { type: "json" }

export const appGroups = ["assistants", "terminalAgents", "agentWorkspaces", "chatPlatforms", "events"] as const
const catalogs = { de, en, es, fr, ja, ko, "zh-Hans": zhHans, "zh-Hant": zhHant } satisfies Record<
  ReturnType<typeof selectDocsLocale>, Record<keyof typeof en, string>
>

export function appGroupMessages(languages: readonly string[] = navigator.languages) {
  const locale = selectDocsLocale(undefined, languages)
  return { locale, messages: catalogs[locale] }
}
