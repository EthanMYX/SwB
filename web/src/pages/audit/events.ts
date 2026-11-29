import { format, formatServerMessage, getLocale, translate, translator, type MessageKey, type ServerMessageFields, type Translate } from "../../i18n/runtime.js"
import { connectorKind } from "../../lib/connector-kind.js"
import { displayReference } from "../../lib/display-reference.js"

type AuditMetadata = {
  agent?: string
  state?: string
  to_scope?: string
  memory_id?: string
  scope?: string
  target_name?: string
  target_label?: string
  target_avatar_url?: string | null
  ref_label?: string
  repo_count?: number
  turn_cap?: number
  visibility?: string
  project_change_keys?: string[]
} & ServerMessageFields<"target_label" | "ref_label" | "target_name">

export type AuditEvent = {
  id: number
  at: string | null
  origin: string
  source: string
  destination: string
  action: string
  outcome: string
  target: string | null
  ref: string | null
  detail?: string | null
  project?: string | null
  metadata?: AuditMetadata
} & ServerMessageFields<"detail">

export type AuditPageData = { items: AuditEvent[]; next_cursor: number | null }

export const auditGroups = {
  All: [],
  Routes: ["route_set", "route_remove", "auto_link", "auto_route", "visibility_set"],
  Tokens: ["token_claim", "routine_claim", "connect_code", "connect_redeem", "connect_revoke", "register", "routine_register", "routine_add", "routine_remove", "add", "remove"],
  Memory: ["memory_write", "memory_delete", "memory_move", "memory_promote", "cross_read"],
  Messages: ["agent_send", "send", "delegate", "fire", "reply", "post", "react", "request_write", "listen_note", "turn_cap", "conversation_resume", "cancel", "webhook", "chat_event", "send_refused", "send_key_fallback", "owner_delivery"],
} as const

export type AuditGroup = keyof typeof auditGroups

export function isAuditGroup(value: string): value is AuditGroup {
  return Object.hasOwn(auditGroups, value)
}

export function isAuditPage(value: unknown): value is AuditPageData {
  return typeof value === "object" && value !== null && "items" in value && Array.isArray(value.items)
    && "next_cursor" in value && (value.next_cursor === null || Number.isSafeInteger(value.next_cursor))
    && value.items.every((item: unknown) => typeof item === "object" && item !== null
      && "id" in item && Number.isSafeInteger(item.id)
      && "at" in item && (item.at === null || typeof item.at === "string")
      && "source" in item && typeof item.source === "string"
      && "origin" in item && typeof item.origin === "string"
      && "action" in item && typeof item.action === "string"
      && "destination" in item && typeof item.destination === "string"
      && "outcome" in item && typeof item.outcome === "string"
      && "target" in item && (item.target === null || typeof item.target === "string")
      && "ref" in item && (item.ref === null || typeof item.ref === "string")
      && (!("detail" in item) || item.detail === null || typeof item.detail === "string")
      && (!("project" in item) || item.project === null || typeof item.project === "string")
      && (!("metadata" in item) || isAuditMetadata(item.metadata)))
}

function isAuditMetadata(value: unknown): value is AuditMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const metadata = value as Record<string, unknown>
  return ["agent", "state", "to_scope", "memory_id", "scope", "target_name", "target_label", "ref_label", "visibility"].every((key) => !(key in metadata) || typeof metadata[key] === "string")
    && (metadata.target_avatar_url == null || typeof metadata.target_avatar_url === "string")
    && ["repo_count", "turn_cap"].every((key) => !(key in metadata) || Number.isSafeInteger(metadata[key]))
}

export function auditProject({ action, target, project }: AuditEvent): string | null {
  if (project) return project
  if (!target) return null
  if (action === "route_set" || action === "route_remove" || action === "auto_route") {
    return target.match(/^[^/]+\/([a-z0-9-]+)$/)?.[1] ?? null
  }
  if (action === "auto_link" || action === "project_create" || action === "project_update") return target
  return target.match(/^project:([a-z0-9-]+)$/)?.[1] ?? null
}

export function isAuditOwner({ source }: AuditEvent) {
  return source === "owner" || source.startsWith("admin:")
}

export function auditActor(item: AuditEvent) {
  const { source } = item
  if (isAuditOwner(item)) return translate("audit.actor.you")
  if (source === "auto") return "SwB"
  return !source || source === "-" ? null : displayReference(source)
}

export function auditActorKind({ origin, source }: AuditEvent) {
  return connectorKind(origin) ?? source
}

const titles: Readonly<Partial<Record<string, readonly [
  past: MessageKey, present: MessageKey, barePast?: MessageKey, barePresent?: MessageKey,
]>>> = {
  route_set: ["audit.event.action.routeSet.past", "audit.event.action.routeSet.present"],
  route_remove: ["audit.event.action.routeRemove.past", "audit.event.action.routeRemove.present"],
  auto_link: ["audit.event.action.autoLink.past", "audit.event.action.autoLink.present"],
  auto_route: ["audit.event.action.autoRoute.past", "audit.event.action.autoRoute.present"],
  visibility_set: ["audit.event.action.visibilitySet.past", "audit.event.action.visibilitySet.present", "audit.event.action.visibilitySet.barePast", "audit.event.action.visibilitySet.barePresent"],
  token_claim: ["audit.event.action.tokenClaim.past", "audit.event.action.tokenClaim.present"],
  connect_code: ["audit.event.action.connectCode.past", "audit.event.action.connectCode.present", "audit.event.action.connectCode.barePast", "audit.event.action.connectCode.barePresent"],
  connect_redeem: ["audit.event.action.connectRedeem.past", "audit.event.action.connectRedeem.present"],
  connect_revoke: ["audit.event.action.connectRevoke.past", "audit.event.action.connectRevoke.present"],
  register: ["audit.event.action.register.past", "audit.event.action.register.present"],
  routine_register: ["audit.event.action.routineRegister.past", "audit.event.action.routineRegister.present"],
  routine_add: ["audit.event.action.routineAdd.past", "audit.event.action.routineAdd.present"],
  routine_claim: ["audit.event.action.routineClaim.past", "audit.event.action.routineClaim.present", "audit.event.action.routineClaim.barePast", "audit.event.action.routineClaim.barePresent"],
  routine_remove: ["audit.event.action.routineRemove.past", "audit.event.action.routineRemove.present"],
  add: ["audit.event.action.routineAdd.past", "audit.event.action.routineAdd.present"],
  remove: ["audit.event.action.routineRemove.past", "audit.event.action.routineRemove.present"],
  project_create: ["audit.event.action.projectCreate.past", "audit.event.action.projectCreate.present"],
  project_update: ["audit.event.action.projectUpdate.past", "audit.event.action.projectUpdate.present"],
  memory_write: ["audit.event.action.memoryWrite.past", "audit.event.action.memoryWrite.present"],
  memory_delete: ["audit.event.action.memoryDelete.past", "audit.event.action.memoryDelete.present"],
  memory_move: ["audit.event.action.memoryMove.past", "audit.event.action.memoryMove.present"],
  memory_promote: ["audit.event.action.memoryPromote.past", "audit.event.action.memoryPromote.present"],
  cross_read: ["audit.event.action.crossRead.past", "audit.event.action.crossRead.present"],
  agent_send: ["audit.event.action.agentSend.past", "audit.event.action.agentSend.present", "audit.event.action.agentSend.barePast", "audit.event.action.agentSend.barePresent"],
  send: ["audit.event.action.agentSend.past", "audit.event.action.agentSend.present", "audit.event.action.agentSend.barePast", "audit.event.action.agentSend.barePresent"],
  delegate: ["audit.event.action.delegate.past", "audit.event.action.delegate.present", "audit.event.action.delegate.barePast", "audit.event.action.delegate.barePresent"],
  fire: ["audit.event.action.fire.past", "audit.event.action.fire.present"],
  reply: ["audit.event.action.reply.past", "audit.event.action.reply.present", "audit.event.action.reply.barePast", "audit.event.action.reply.barePresent"],
  post: ["audit.event.action.post.past", "audit.event.action.post.present", "audit.event.action.post.barePast", "audit.event.action.post.barePresent"],
  react: ["audit.event.action.react.past", "audit.event.action.react.present", "audit.event.action.react.barePast", "audit.event.action.react.barePresent"],
  request_write: ["audit.event.action.requestWrite.past", "audit.event.action.requestWrite.present", "audit.event.action.requestWrite.barePast", "audit.event.action.requestWrite.barePresent"],
  listen_note: ["audit.event.action.listenNote.past", "audit.event.action.listenNote.present"],
  conversation_resume: ["audit.event.action.conversationResume.past", "audit.event.action.conversationResume.present"],
  cancel: ["audit.event.action.cancel.past", "audit.event.action.cancel.present"],
  send_refused: ["audit.event.action.sendRefused.past", "audit.event.action.sendRefused.present", "audit.event.action.sendRefused.barePast", "audit.event.action.sendRefused.barePresent"],
  send_key_fallback: ["audit.event.action.sendKeyFallback.past", "audit.event.action.sendKeyFallback.present", "audit.event.action.sendKeyFallback.barePast", "audit.event.action.sendKeyFallback.barePresent"],
}

const authTitles = {
  auth_failure: ["audit.event.action.authFailure.past", "audit.event.action.authFailure.withTarget"],
  auth_missing: ["audit.event.action.authMissing.past", "audit.event.action.authMissing.withTarget"],
  oauth_refused: ["audit.event.action.oauthRefused.past", "audit.event.action.oauthRefused.withTarget"],
  rate_limited: ["audit.event.action.rateLimited.past", "audit.event.action.rateLimited.withTarget"],
} as const

const actionLabels: Readonly<Partial<Record<string, MessageKey>>> = {
  agent_rename: "audit.event.actionCode.agentRename",
  "bot_identity.reset": "audit.event.actionCode.botIdentityReset",
  "bot_identity.set": "audit.event.actionCode.botIdentitySet",
  chat_event: "audit.event.actionCode.chatEvent",
  companion_capabilities: "audit.event.actionCode.companionCapabilities",
  companion_claim: "audit.event.actionCode.companionClaim",
  companion_code: "audit.event.actionCode.companionCode",
  companion_grant: "audit.event.actionCode.companionGrant",
  companion_invoke: "audit.event.actionCode.companionInvoke",
  companion_pair: "audit.event.actionCode.companionPair",
  companion_revoke: "audit.event.actionCode.companionRevoke",
  companion_update: "audit.event.actionCode.companionUpdate",
  context_noted: "audit.event.actionCode.contextNoted",
  context_rate_limited: "audit.event.actionCode.contextRateLimited",
  credential_rejected: "audit.event.actionCode.credentialRejected",
  events_deactivate: "audit.event.actionCode.eventsDeactivate",
  events_refresh: "audit.event.actionCode.eventsRefresh",
  events_subscribe: "audit.event.actionCode.eventsSubscribe",
  events_unsubscribe: "audit.event.actionCode.eventsUnsubscribe",
  login_link_minted: "audit.event.actionCode.loginLinkMinted",
  login_link_used: "audit.event.actionCode.loginLinkUsed",
  loop_guard: "audit.event.actionCode.loopGuard",
  memory_backup_failed: "audit.event.actionCode.memoryBackupFailed",
  memory_grant_removed: "audit.event.actionCode.memoryGrantRemoved",
  "modes.set": "audit.event.actionCode.modesSet",
  muse_hook_revoke: "audit.event.actionCode.museHookRevoke",
  muse_hook_setup: "audit.event.actionCode.museHookSetup",
  owner_delivery: "audit.event.actionCode.ownerDelivery",
  owner_setup: "audit.event.actionCode.ownerSetup",
  public_url_changed: "audit.event.actionCode.publicUrlChanged",
  reply_withheld: "audit.event.actionCode.replyWithheld",
  routed: "audit.event.actionCode.routed",
  secret_claim: "audit.event.actionCode.secretClaim",
  update_attempt: "audit.event.actionCode.updateAttempt",
  update_check: "audit.event.actionCode.updateCheck",
}

const stateLabels: Readonly<Partial<Record<string, MessageKey>>> = {
  applied: "audit.event.state.applied",
  candidates: "audit.event.state.candidates",
  disabled: "audit.event.state.disabled",
  dropped: "audit.event.state.dropped",
  error: "audit.event.state.error",
  failed: "audit.event.state.failed",
  major: "audit.event.state.major",
  pending: "audit.event.state.pending",
  queued: "audit.event.state.queued",
  refused: "audit.event.state.refused",
  rejected: "audit.event.state.rejected",
  rolled_back: "audit.event.state.rolledBack",
  unavailable: "audit.event.state.unavailable",
  updated: "audit.event.state.updated",
  verifying: "audit.event.state.verifying",
}

function stateLabel(state: string) {
  const key = Object.hasOwn(stateLabels, state) ? stateLabels[state] : undefined
  return key ? translate(key) : state
}

function visibilityLabel(value: string) {
  return value === "shared" ? translate("audit.event.visibility.shared")
    : value === "private" ? translate("audit.event.visibility.private")
    : value
}

export function auditDetail({ action, detail, detail_key, detail_args, metadata }: AuditEvent, t: Translate = translate) {
  if (action === "visibility_set" && detail) return visibilityLabel(detail)
  const changes = metadata?.project_change_keys
  if (action === "project_update" && Array.isArray(changes) && changes.length) {
    const parts = [formatServerMessage(t, "", detail_key, detail_args), ...changes.map((key) => formatServerMessage(t, "", key))]
    return parts.every(Boolean) ? parts.join(" ") : detail
  }
  const args = action === "turn_cap" && typeof detail_args?.count === "number"
    ? { ...detail_args, count: format.number(detail_args.count, { useGrouping: false }) }
    : detail_args
  return formatServerMessage(t, detail, detail_key, args)
}

export function auditText(item: AuditEvent): string {
  return displayReference(auditSentence(item))
}

function auditSentence({ action, target, ref, destination, outcome, metadata, project }: AuditEvent): string {
  const memoryPath = action.startsWith("memory_")
    ? target?.match(/^(?:general|project:[a-z0-9-]+)\/(?:[a-z0-9_.-]+\/)+([a-z0-9_.-]+)$/)
    : null
  const targetLabel = formatServerMessage(translate, metadata?.target_label, metadata?.target_label_key, metadata?.target_label_args)
  const refLabel = formatServerMessage(translate, metadata?.ref_label, metadata?.ref_label_key, metadata?.ref_label_args)
  target = targetLabel || memoryPath?.[1] || (target && displayReference(target))
  ref = refLabel || (ref && displayReference(ref))
  if (action === "route_set" && outcome === "ok" && metadata?.target_name) {
    const platform = metadata.agent === "github" ? "GitHub" : metadata.agent === "slack" ? "Slack"
      : metadata.agent || project || translate("audit.event.defaultPlatform")
    const targetName = formatServerMessage(translate, metadata.target_name, metadata.target_name_key, metadata.target_name_args)
    const vars = { platform, target: displayReference(targetName, "Capy Captain") }
    const count = metadata.repo_count
    return count
      ? translator(getLocale()).plural("audit.event.routedRepositories", Math.max(0, count), {
        ...vars, count: format.number(count, { useGrouping: false }),
      })
      : translate("audit.event.routed", vars)
  }
  if (action === "turn_cap") {
    const count = metadata?.turn_cap
    if (count) {
      const formatted = format.number(count, { useGrouping: false })
      const t = translator(getLocale())
      return ref
        ? t.plural("audit.event.pausedReferenceAtCount", count, { ref, count: formatted })
        : t.plural("audit.event.pausedAtCount", count, { count: formatted })
    }
    return ref ? translate("audit.event.pausedWithReference", { ref }) : translate("audit.event.paused")
  }
  if (action === "webhook") {
    const key = outcome === "dropped" ? "audit.event.webhook.dropped"
      : outcome === "refused" ? "audit.event.webhook.refused"
      : outcome === "error" ? "audit.event.webhook.failed"
      : "audit.event.webhook.received"
    return translate(key, { target: target || destination })
  }
  if (action === "chat_event" && outcome === "dropped") return translate("audit.event.chatDropped", { target: target || destination })
  if (action === "tool_refused") return target ? translate("audit.event.toolRefused", { target }) : translate("audit.event.toolRequestRefused")
  if (action === "memory_write" && metadata?.scope) return translate("audit.event.action.memoryWrite.past")
  if (action === "auth_failure" || action === "auth_missing" || action === "oauth_refused" || action === "rate_limited") {
    const [title, withTarget] = authTitles[action]
    const protocol = "OAuth"
    return target ? translate(withTarget, { target, protocol }) : translate(title, { protocol })
  }
  if (outcome === "queued" && (action === "post" || action === "react" || action === "request_write")) {
    return target ? translate("audit.event.action.approvalWithTarget", { target }) : translate("audit.event.action.approval")
  }
  let subject = target
  if (action === "route_set" || action === "route_remove") {
    const agent = metadata?.agent
    subject = agent && project ? translate("audit.event.route.agentAndProject", { agent, project, destination })
      : agent ? translate("audit.event.route.agent", { agent, destination })
      : project ? translate("audit.event.route.project", { project, destination })
      : translate("audit.event.route.via", { destination })
  } else if (action === "memory_move" || action === "memory_promote") {
    const memory = metadata?.memory_id
    const scope = metadata?.to_scope
    subject = scope
      ? memory ? translate("audit.event.move.memoryToScope", { memory, scope }) : translate("audit.event.move.toScope", { scope })
      : memory && target ? translate("audit.event.move.memoryToTarget", { memory, target }) : memory || target
  } else if (action === "visibility_set" && metadata?.visibility) {
    const visibility = visibilityLabel(metadata.visibility)
    subject = target ? translate("audit.event.visibility.targetToVisibility", { target, visibility })
      : translate("audit.event.visibility.toVisibility", { visibility })
  } else if (action === "listen_note") {
    subject = null
  } else if (action === "conversation_resume") {
    subject ||= ref
  }
  const words = Object.hasOwn(titles, action) ? titles[action] : undefined
  if (!words) {
    const actionKey = Object.hasOwn(actionLabels, action) ? actionLabels[action] : undefined
    const label = action.replaceAll("_", " ")
    const name = actionKey ? translate(actionKey, { product: "Muse" }) : label.charAt(0).toUpperCase() + label.slice(1)
    const where = subject || destination
    const summary = name && where ? translate("audit.event.sentence.subject", { action: name, subject: where }) : name || where
    if (outcome === "ok") return summary
    const state = stateLabel(outcome)
    return summary ? translate("audit.event.sentence.state", { action: summary, state })
      : translate("audit.event.sentence.stateOnly", { state })
  }
  const [past, present, barePast = past, barePresent = present] = words
  const outcomeLabel = outcome === "refused" ? "audit.event.outcome.refused"
    : outcome === "error" || outcome === "failed" ? "audit.event.outcome.failed"
    : outcome === "duplicate" ? "audit.event.outcome.duplicate" : null
  const result = outcomeLabel ? translate(outcomeLabel, { action: translate(subject ? present : barePresent) })
    : translate(subject ? past : barePast)
  const state = metadata?.state ? stateLabel(metadata.state) : outcome === "queued" ? stateLabel(outcome) : null
  if (subject && state) return translate("audit.event.sentence.subjectAndState", { action: result, subject, state })
  if (subject) return translate("audit.event.sentence.subject", { action: result, subject })
  return state ? translate("audit.event.sentence.state", { action: result, state }) : result
}
