import { formatServerMessage, translate, type MessageKey, type ServerMessageFields, type Translate } from "../../i18n/runtime.js"
import { agentToolKind, agentToolLabel, localSessionTool, sessionIdentity } from "../../lib/agent-identity.js"
import { consoleIdentity, type ConsoleIdentity } from "../../lib/console-identity.js"
import { displayReference } from "../../lib/display-reference.js"

export type PendingWrite = {
  id: string
  workspace: string
  identity: string
  action: string
  key_id: string
  sender?: Sender
  created_at: string | null
  expires_at: string | null
  channel?: string | null
  channel_name?: string | null
  persona?: string | null
  text?: string | null
  name?: string | null
  thread_ts?: string | null
}

export type Pause = { root: string; turns: number; paused_at: string | null; conversation: Conversation | null }

export type Conversation = {
  handle: string
  owner: string
  destination: string
  destination_kind?: string | null
  source_kind?: string | null
  ref: string
  project: string | null
  title: string | null
  target: string | null
  status: string | null
  open: boolean
  created_at: string | null
  updated_at: string | null
  first_sender?: Sender | null
  first_target?: string | null
  target_kind?: string | null
  target_avatar_url?: string | null
  unread?: boolean
  for_owner?: boolean
  notice?: string | null
} & ServerMessageFields<"title" | "first_target" | "channel_label">

export type Sender = {
  kind?: string | null
  avatar_url?: string | null
  name?: string | null
  label?: string | null
  agent?: string | null
  auth?: string | null
  trust?: string | null
  workspace?: string | null
  channel?: string | null
  channel_name?: string | null
  user?: string | null
  user_name?: string | null
  thread_id?: string | null
  thread_ts?: string | null
  ts?: string | null
  message_id?: string | null
  author?: string | null
  title?: string | null
  dot?: string | null
  block?: string | null
} & ServerMessageFields<"name">

export type ConversationItem = {
  cursor: number
  handle?: string
  kind: string
  at: string | null
  text?: string | null
  status?: string | null
  final?: boolean | null
  in_reply_to?: string | null
  trust?: string | null
  project?: string | null
  target?: string | null
  target_kind?: string | null
  event_id?: string | null
  slack_kind?: string | null
  count?: number | null
  from?: Sender
}

export type InboxData = {
  pending_writes: PendingWrite[]
  turn_cap: number | null
  pauses: Pause[]
  conversations: Conversation[]
  next_cursor: string | null
}
type ConversationData = { conversation: Conversation; items: ConversationItem[]; cursor: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function strings(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => typeof value[field] === "string")
}

function nullableStrings(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => value[field] === null || typeof value[field] === "string")
}

function optionalStrings(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => !(field in value) || value[field] === null || typeof value[field] === "string")
}

function isPendingWrite(value: unknown): value is PendingWrite {
  return isRecord(value) && strings(value, ["id", "workspace", "identity", "action", "key_id"])
    && nullableStrings(value, ["created_at", "expires_at"])
    && optionalStrings(value, ["channel", "channel_name", "persona", "text", "name", "thread_ts"])
    && (value.sender === undefined || isSender(value.sender))
}

function isPause(value: unknown): value is Pause {
  return isRecord(value) && typeof value.root === "string" && Number.isSafeInteger(value.turns)
    && nullableStrings(value, ["paused_at"])
    && (value.conversation === null || isConversation(value.conversation))
}

function isConversation(value: unknown): value is Conversation {
  return isRecord(value) && strings(value, ["handle", "owner", "destination", "ref"])
    && nullableStrings(value, ["project", "title", "target", "status", "created_at", "updated_at"]) && typeof value.open === "boolean"
    && optionalStrings(value, ["first_target", "destination_kind", "source_kind", "target_kind", "target_avatar_url"])
    && (value.first_sender == null || isSender(value.first_sender))
    && (value.unread === undefined || typeof value.unread === "boolean")
    && (value.for_owner === undefined || typeof value.for_owner === "boolean")
    && (value.notice == null || typeof value.notice === "string")
}

function isSender(value: unknown): value is Sender {
  return isRecord(value) && optionalStrings(value, [
    "kind", "avatar_url", "name", "label", "agent", "auth", "trust", "workspace", "channel", "channel_name", "user", "user_name",
    "thread_id", "thread_ts", "ts", "message_id", "author", "title", "dot", "block",
  ])
}

function isItem(value: unknown): value is ConversationItem {
  return isRecord(value) && Number.isSafeInteger(value.cursor) && typeof value.kind === "string" && nullableStrings(value, ["at"])
    && (value.handle === undefined || typeof value.handle === "string")
    && optionalStrings(value, ["text", "status", "in_reply_to", "trust", "project", "target", "target_kind", "event_id", "slack_kind"])
    && (value.final == null || typeof value.final === "boolean")
    && (value.count == null || Number.isSafeInteger(value.count))
    && (value.from === undefined || isSender(value.from))
}

export function isInbox(value: unknown): value is InboxData {
  return isRecord(value)
    && Array.isArray(value.pending_writes) && value.pending_writes.every(isPendingWrite)
    && (value.turn_cap === null || Number.isSafeInteger(value.turn_cap))
    && Array.isArray(value.pauses) && value.pauses.every(isPause)
    && Array.isArray(value.conversations) && value.conversations.every(isConversation)
    && nullableStrings(value, ["next_cursor"])
}

export function isConversationPage(value: unknown): value is ConversationData {
  return isRecord(value) && isConversation(value.conversation) && Number.isSafeInteger(value.cursor)
    && Array.isArray(value.items) && value.items.every(isItem)
}

export function isWriteDecision(value: unknown): value is { id: string; status: string } {
  return isRecord(value) && strings(value, ["id", "status"])
}

export function isResumed(value: unknown): value is { root: string; resumed: true } {
  return isRecord(value) && typeof value.root === "string" && value.resumed === true
}

export function conversationTitle(row?: Conversation | null, t: Translate = translate) {
  return formatServerMessage(t, row?.title, row?.title_key, row?.title_args)
}

export function participants(row: Conversation, t: Translate = translate): { from: ConsoleIdentity; to: ConsoleIdentity } {
  const destination = row.destination_kind || row.destination
  const ownerFallback = row.destination === "mailbox" || destination === "slack"
  const firstTarget = formatServerMessage(t, row.first_target, row.first_target_key, row.first_target_args)
  const target = firstTarget || row.target
  const targetAgent = (row.target || target)?.match(/^agent:(.+)$/)?.[1]
  const agentTarget = row.target_kind === "agent" || (!row.target_kind && (targetAgent || (!target && ownerFallback)))
  const sessionTool = localSessionTool(row.target) ?? (row.target_kind === "session" ? agentToolKind(destination) : undefined)
  const session = sessionTool && sessionIdentity({ name: target && target !== row.target ? target : "", kind: sessionTool })
  const from = senderIdentity(row.first_sender, row.source_kind, t)
    ?? (!row.first_sender ? consoleIdentity({ source: ownerFallback ? row.ref : row.owner,
      mark: destination === "slack" ? "slack" : undefined }, t) : null)
    ?? { label: t("inbox.filter.sender"), kind: "person" }
  const to = consoleIdentity(session ? { name: session.label, mark: session.kind, kind: "agent" } : {
    source: agentTarget ? targetAgent || row.target || target || row.owner : undefined,
    name: firstTarget ? agentToolLabel(displayReference(firstTarget))
      : agentTarget ? undefined : displayReference(target || row.ref || row.destination),
    mark: agentTarget ? agentToolKind(targetAgent) : row.target_kind === "routine" && targetAgent === "grok" ? "grok-bot"
      : row.target_kind || destination,
    kind: row.target_kind === "owner" ? "owner" : undefined,
  }, t) ?? { label: t("inbox.filter.recipient"), kind: "person" }
  return { from, to }
}

export function senderIdentity(sender?: Sender | null, sourceKind?: string | null, t: Translate = translate) {
  if (!sender) return null
  const channel = sender.channel_name || sender.channel
  const name = formatServerMessage(t, sender.name, sender.name_key, sender.name_args)
    || sender.user_name || sender.author || sender.label || sender.title || sender.user || sender.dot
    || (sender.kind === "slack" && channel ? channelLabel(channel) : undefined)
  const mark = sender.kind === "watch"
    ? sourceKind || (["slack", "discord", "telegram", "matrix", "wechat"].includes(sender.block ?? "") ? sender.block : "github")
    : sender.kind === "agent" ? agentToolKind(sender.agent) : sender.kind
  const kind = sender.auth === "owner_session" || sender.kind === "owner" ? "owner"
    : sender.kind === "delegate" ? "delegate"
    : sender.kind === "watch" ? "service"
    : sender.kind === "agent" || (!sender.kind && sender.agent) ? undefined : "person"
  const label = name && displayReference(name)
  return consoleIdentity({ source: sender.agent, name: label && sender.kind === "agent" ? agentToolLabel(label) : label, mark, kind }, t)
}

export function channelLabel(channel: string) {
  return /^[CGD][A-Z0-9]{6,}$/.test(channel) || channel.startsWith("#") ? channel : `#${channel}`
}

export function approvalTitle({ action, identity, channel, channel_name, thread_ts }: PendingWrite) {
  const address = channel_name || channel
  const platform = "Slack"
  const target = address ? channelLabel(address) : platform
  const asYou = identity === "user"
  if (action === "post_message") {
    const key = thread_ts
      ? (asYou ? "inbox.approval.replyAsYou" : "inbox.approval.reply")
      : (asYou ? "inbox.approval.postAsYou" : "inbox.approval.post")
    return translate(key, { target })
  }
  if (action === "add_reaction") {
    return translate(asYou ? "inbox.approval.reactAsYou" : "inbox.approval.react", { target })
  }
  return address
    ? translate("inbox.approval.requestIn", { platform, target })
    : translate("inbox.approval.request", { platform })
}

const statusLabels: Readonly<Partial<Record<string, MessageKey>>> = {
  sent: "inbox.status.sent",
  delivered: "inbox.status.delivered",
  answered: "inbox.status.answered",
  completed: "inbox.status.completed",
  cancelled: "inbox.status.cancelled",
  open: "inbox.status.open",
  closed: "inbox.status.closed",
  pending: "inbox.status.pending",
  running: "inbox.status.running",
  failed: "inbox.status.failed",
  done: "inbox.status.done",
  working: "inbox.status.working",
  waiting: "inbox.status.waiting",
  idle: "inbox.status.idle",
  archived: "inbox.status.archived",
  needs_you: "inbox.status.needsYou",
}

export function statusLabel(status: string) {
  const label = Object.hasOwn(statusLabels, status) ? statusLabels[status] : undefined
  return label ? translate(label) : status.replaceAll("_", " ")
}

const kindLabels: Readonly<Partial<Record<string, MessageKey>>> = {
  message: "inbox.itemKind.message",
  reply: "inbox.itemKind.reply",
  final: "inbox.itemKind.final",
  watch_digest: "inbox.itemKind.watchDigest",
  triage_note: "inbox.itemKind.triageNote",
  context: "inbox.itemKind.context",
  conversation: "inbox.itemKind.conversation",
  error: "inbox.itemKind.error",
  status: "inbox.itemKind.status",
  ask: "inbox.itemKind.ask",
  listen_note: "inbox.itemKind.listenNote",
}

const eventPlatforms: Readonly<Partial<Record<string, string>>> = {
  telegram_event: "telegram", discord_event: "discord", wechat_event: "wechat",
}
const slackEventKinds: Readonly<Partial<Record<string, MessageKey>>> = {
  mention: "inbox.itemKind.slackMention", dm: "inbox.itemKind.slackDm", watched: "inbox.itemKind.slackWatched",
}

export function itemKindLabel({ kind, slack_kind }: ConversationItem) {
  if (kind === "slack_event") {
    const label = slack_kind && Object.hasOwn(slackEventKinds, slack_kind) ? slackEventKinds[slack_kind] : undefined
    return label ? translate(label) : slack_kind || translate("inbox.itemKind.platformEvent", { platform: "Slack" })
  }
  const platform = Object.hasOwn(eventPlatforms, kind) ? eventPlatforms[kind] : undefined
  if (platform) return translate("inbox.itemKind.platformEvent", { platform })
  const label = Object.hasOwn(kindLabels, kind) ? kindLabels[kind] : undefined
  return label ? translate(label) : kind.replaceAll("_", " ")
}

const senderKinds: Readonly<Partial<Record<string, MessageKey>>> = {
  agent: "inbox.senderKind.agent",
  watch: "inbox.senderKind.watch",
}

export function senderKindLabel(kind: string) {
  const label = Object.hasOwn(senderKinds, kind) ? senderKinds[kind] : undefined
  return label ? translate(label) : kind.replaceAll("_", " ")
}

const trustLevels: Readonly<Partial<Record<string, MessageKey>>> = {
  external: "inbox.trustLevel.external",
  known: "inbox.trustLevel.known",
  owner: "inbox.trustLevel.owner",
  trusted: "inbox.trustLevel.trusted",
  untrusted: "inbox.trustLevel.untrusted",
}

export function trustLabel(trust: string) {
  const label = Object.hasOwn(trustLevels, trust) ? trustLevels[trust] : undefined
  return label ? translate(label) : trust
}
