import { Bot, Brain, Inbox, Info, KeyRound, ScrollText, Settings } from "lucide-react"
import type { Translate } from "@/i18n/runtime"
import { connectorBrands } from "@/lib/connector-kind"

export const primarySections = [
  { name: "nav.agents", to: "/agents", icon: Bot },
  { name: "nav.tokens", to: "/tokens", icon: KeyRound },
  { name: "nav.inbox", to: "/inbox", icon: Inbox },
  { name: "nav.memory", to: "/memory", icon: Brain },
  { name: "nav.audit", to: "/audit", icon: ScrollText },
] as const

export const utilitySections = [
  { name: "nav.settings", to: "/settings", icon: Settings },
] as const

export const sections = [...primarySections, ...utilitySections, { name: "nav.about", to: "/about", icon: Info }] as const

export const connectionPlatforms = ["slack", "discord", "telegram", "lark", "matrix", "wechat", "imessage", "github", "webhook"] as const
export type ConnectionPlatform = typeof connectionPlatforms[number]

export function connectionName(platform: ConnectionPlatform, t: Translate) {
  return platform === "webhook" ? t("connections.webhook.name") : connectorBrands[platform]
}

export function isConnectionPlatform(value: string | undefined): value is ConnectionPlatform {
  return connectionPlatforms.some(platform => platform === value)
}

export function connectionGroup(platform: ConnectionPlatform) {
  return platform === "github" || platform === "webhook" ? "events" : "chatPlatforms"
}

export function isSection(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`)
}
