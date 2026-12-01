import type { ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Actor } from "@/components/console/actor"
import { ConfirmAction } from "@/components/console/confirm-action"
import { Lamp } from "@/components/console/lamp"
import { Time } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { isObject, requestJson, sessionQuery } from "@/lib/api"
import { consoleIdentity } from "@/lib/console-identity"
import { useFormat, useT } from "../../i18n"
import { auditText } from "../audit/events"
import { agentDetailKey, agentKindLabels, agentListKey, type Agent, type AgentDetail } from "./data"

const row = "grid min-h-row grid-cols-settings items-center gap-x-3 border-b py-2 text-body-sm"

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 first:mt-2">
      <h3 className="mb-1 text-heading-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className={row}><span className="text-muted-foreground">{label}</span><div className="min-w-0 wrap-anywhere">{children}</div></div>
}

export function AgentSettings({ agent, detail }: { agent: Agent; detail: AgentDetail }) {
  const t = useT()
  const format = useFormat()
  const client = useQueryClient()
  const navigate = useNavigate()
  const session = useQuery(sessionQuery)
  const csrf = session.data?.csrf ?? null
  const identity = consoleIdentity(agent.registered_by, t)
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: agentListKey }), client.invalidateQueries({ queryKey: agentDetailKey }),
  ])
  const post = (path: string, body?: unknown) => requestJson(path, (value): value is Record<string, unknown> => isObject(value),
    { method: "POST", csrf, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) })
  const saved = { onSuccess: async () => { toast.success(t("agents.settings.saved")); await refresh() }, onError: () => toast.error(t("agents.settings.saveFailed")) }
  const visibility = useMutation({ mutationFn: (value: string) => post("/api/visibility", { resource: agent.visibility_resource, visibility: value }), ...saved })
  const primary = useMutation({
    mutationFn: () => post(`/api/routines/${encodeURIComponent(agent.reference)}/primary?${new URLSearchParams({ block: agent.block ?? "" })}`), ...saved,
  })
  const leave = { onSuccess: async () => { toast.success(t("agents.settings.removed")); await refresh(); void navigate("/agents", { replace: true }) },
    onError: () => toast.error(t("agents.settings.removeFailed")) }
  const removeRoutine = useMutation({
    mutationFn: () => post(`/api/routines/${encodeURIComponent(agent.reference)}/remove?${new URLSearchParams({ block: agent.block ?? "" })}`), ...leave,
  })
  const revoke = useMutation({
    mutationFn: (id: string) => post(`/api/pairing/keys/${encodeURIComponent(id)}/revoke`),
    onSuccess: async (_, id) => {
      toast.success(t("agents.tokens.revoked"))
      await refresh()
      if (agent.type === "key" && agent.reference === id) void navigate("/agents", { replace: true })
    },
    onError: () => toast.error(t("agents.tokens.revokeFailed")),
  })
  const busy = !csrf || visibility.isPending || primary.isPending || removeRoutine.isPending || revoke.isPending
  const target = agent.visibility_resource
  const current = typeof agent.visibility === "string" ? agent.visibility : agent.visibility ? "custom" : undefined
  const options = [
    { value: "private", label: t("agents.visibility.private") }, { value: "shared", label: t("agents.visibility.shared") },
    ...(current === "custom" ? [{ value: "custom", label: format.list(agent.visibility as string[], { type: "unit" }) }] : []),
  ]
  const removable = agent.type === "routine" && agent.stored
  return (
    <div className="pb-6">
      <Section title={t("agents.settings.details")}>
        <Row label={t("agents.field.kind")}>{t(agentKindLabels[agent.type], { protocol: "MCP" })}</Row>
        {agent.claude_project && <Row label={t("agents.field.claudeProject")}>{agent.claude_project}</Row>}
        {agent.type === "routine" && agent.name !== agent.reference && <Row label={t("agents.field.routine")}>{agent.reference}</Row>}
        {agent.routine_id && <Row label={t("agents.field.routineId")}><span className="font-mono text-mono-sm">{agent.routine_id}</span></Row>}
        {agent.address && <Row label={t("agents.field.address")}><span className="font-mono text-mono-sm">{agent.address}</span></Row>}
        <Row label={t("agents.field.projects")}>{format.list(agent.projects, { type: "unit" })}</Row>
        {(identity || agent.registered_at) && <Row label={t("agents.field.registeredBy")}>
          <Actor identity={identity}>{agent.registered_at && <>{identity && /* i18n-literal */ ", "}<Time value={agent.registered_at} /></>}</Actor>
        </Row>}
        <Row label={t("agents.field.lastSeen")}>
          <span className="flex items-center gap-2"><Lamp state={agent.state} label={t(agent.state === "on" ? "agents.status.active"
            : agent.state === "fault" ? "agents.status.needsAttention" : "agents.status.inactive")} /><Time value={agent.last_seen} /></span>
        </Row>
      </Section>
      {(target && current || agent.type === "routine") && <Section title={t("agents.settings.settings")}>
        {target && current && <Row label={t("agents.field.visibility")}>
          <Select label={t("agents.field.visibility")} options={options} value={current} disabled={busy}
            onValueChange={value => { if (value !== "custom" && value !== current) visibility.mutate(value) }} />
        </Row>}
        {agent.type === "routine" && <Row label={t("agents.routines.primary")}>
          <label className="inline-flex min-h-9 items-center">
            <input role="switch" type="checkbox" className="peer sr-only" aria-label={t("agents.routines.primary")}
              checked={!!agent.primary} disabled={busy || !agent.stored || !!agent.primary} onChange={() => primary.mutate()} />
            <span aria-hidden className="relative h-4.5 w-8 shrink-0 rounded-full border border-border-strong bg-muted before:absolute before:top-0.5 before:left-0.5 before:size-3 before:rounded-full before:bg-muted-foreground peer-checked:bg-foreground peer-checked:before:translate-x-3.5 peer-checked:before:bg-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-45" />
          </label>
        </Row>}
      </Section>}
      {detail.keys.length > 0 && <Section title={t("agents.tabs.tokens")}>
        {detail.keys.map(key => <Row key={key.id} label={key.project || t("agents.tokens.allProjects")}>
          <span className="font-mono text-mono-sm">{key.id}</span>{key.created_at && <span className="text-muted-foreground">{t("agents.tokens.added")}<Time value={key.created_at} /></span>}
        </Row>)}
      </Section>}
      {detail.audit.length > 0 && <Section title={t("agents.tabs.activity")}>
        <ul>{detail.audit.slice(0, 20).map(entry => <li key={entry.id} className="flex items-center justify-between gap-3 border-b py-2.5 text-body-sm">
          <span className="min-w-0 wrap-anywhere">{auditText(entry)}</span><Time value={entry.at} className="shrink-0 text-muted-foreground" />
        </li>)}</ul>
      </Section>}
      {(removable || detail.keys.length > 0) && <section className="mt-10 border-t pt-4">
        <div className="flex flex-wrap gap-2">
          {removable && <ConfirmAction title={t("agents.routines.confirmRemove", { name: agent.name })} action={t("agents.routines.remove")} onConfirm={() => removeRoutine.mutate()}>
            <Button variant="destructive" size="sm" disabled={busy}>{t("agents.routines.removeNamed", { name: agent.name })}</Button>
          </ConfirmAction>}
          {detail.keys.map(key => <ConfirmAction key={key.id} title={t("agents.tokens.confirmRevoke", { id: key.id })} action={t("agents.tokens.revoke")} onConfirm={() => revoke.mutate(key.id)}>
            <Button variant="destructive" size="sm" disabled={busy}>{t("agents.tokens.revokeNamed", { id: key.id })}</Button>
          </ConfirmAction>)}
        </div>
      </section>}
    </div>
  )
}
