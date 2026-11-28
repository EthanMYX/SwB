import type { OpenClawConfig } from "openclaw/plugin-sdk/channel-core"

type AccountConfig = {
  enabled?: boolean
  url?: string
  key?: string | { source: string; provider: string; id: string }
}

type ChannelConfig = AccountConfig & {
  accounts?: Record<string, AccountConfig>
  defaultAccount?: string
}

export type Account = {
  accountId: string
  enabled: boolean
  url?: string
  key?: string
}

function channel(cfg: OpenClawConfig): ChannelConfig | undefined {
  return cfg.channels?.swb as ChannelConfig | undefined
}

export function listAccountIds(cfg: OpenClawConfig): string[] {
  const section = channel(cfg)
  const ids = Object.keys(section?.accounts ?? {})
  if (!ids.length || section?.key) ids.push("default")
  return [...new Set(ids)]
}

export function defaultAccountId(cfg: OpenClawConfig): string {
  const ids = listAccountIds(cfg)
  const preferred = channel(cfg)?.defaultAccount
  if (preferred && ids.includes(preferred)) return preferred
  return ids.includes("default") ? "default" : ids[0]
}

function accountConfig(cfg: OpenClawConfig, accountId?: string | null) {
  const section = channel(cfg)
  const id = accountId ?? defaultAccountId(cfg)
  const nested = Object.hasOwn(section?.accounts ?? {}, id) ? section?.accounts?.[id] : undefined
  return {
    accountId: id,
    enabled: Boolean(section) && section?.enabled !== false && nested?.enabled !== false,
    url: normalizeUrl(nested?.url ?? section?.url),
    key: nested?.key ?? (id === "default" ? section?.key ?? process.env.SWB_KEY : undefined),
  }
}

export function resolveAccount(cfg: OpenClawConfig, accountId?: string | null): Account {
  const account = accountConfig(cfg, accountId)
  return { ...account, key: typeof account.key === "string" ? account.key.trim() : undefined }
}

export function inspectAccount(cfg: OpenClawConfig, accountId?: string | null) {
  const account = accountConfig(cfg, accountId)
  return {
    enabled: account.enabled,
    configured: Boolean(account.url && (typeof account.key === "string" ? account.key.trim() : account.key)),
  }
}

function normalizeUrl(value?: string): string | undefined {
  if (!value) return
  try {
    const url = new URL(value)
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return
    return url.href.replace(/\/+$/, "")
  } catch {
    return
  }
}
