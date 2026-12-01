import { agentLogo, agentToolLabel, sessionIdentity } from "./agent-identity.js"

export type TargetFacts = {
  kind: string; id?: string; name: string; block?: string; agent?: string | null; harness?: string | null
  detail?: string | null; claude_project?: string | null; console_avatar_url?: string | null; persona?: { id?: string | null } | null
}

export function routineMark(agent?: string | null) {
  return agent === "grok" ? "grok-bot" : agentLogo(agent || "claude")
}

export function targetIdentity(target: TargetFacts): { label: string; kind: string; avatarUrl?: string | null } {
  if (target.kind === "session") return sessionIdentity({
    name: target.name, kind: target.agent || target.persona?.id || target.block || target.kind,
    harness: target.harness, detail: target.detail, avatarUrl: target.console_avatar_url,
  })
  if (target.kind === "routine") return { label: target.claude_project || target.id || target.name, kind: routineMark(target.agent) }
  if (target.kind === "captain") return { label: target.name, kind: "captain" }
  if (target.kind === "agent") return { label: agentToolLabel(target.name), kind: agentLogo(target.id ?? target.name) }
  return { label: target.name, kind: target.kind, avatarUrl: target.console_avatar_url }
}
