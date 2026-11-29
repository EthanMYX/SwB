import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft } from "lucide-react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"
import { Actor } from "@/components/console/actor"
import { ConfirmAction } from "@/components/console/confirm-action"
import { AvatarTile } from "@/components/avatar-tile"
import { Time } from "@/components/time"
import { Lamp } from "@/components/console/lamp"
import { DataState, type DataStateProps } from "@/components/data-state"
import { LoadingSkeleton, Skeleton } from "@/components/loading-skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/tabs"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/sheet"
import { isObject, requestJson, sessionQuery } from "@/lib/api"
import { consoleIdentity, hasIndependentRegistrant, type ConsoleIdentity } from "@/lib/console-identity"
import { useFormat, useT } from "../i18n"
import { AgentSetup } from "./agents/setup"
import { auditText } from "./audit/events"
import { agentDetailKey, agentKindLabels, agentListKey, getAgentDetail, listAgents, type Agent, type AgentDetail } from "./agents/data"

const detailPath = (id: string) => `/agents/${encodeURIComponent(id)}`
function AgentLamp({ state }: { state: Agent["state"] }) {
  const t = useT()
  return <Lamp state={state} label={t(state === "on" ? "agents.status.active" : state === "fault" ? "agents.status.needsAttention" : "agents.status.inactive")} />
}

function Registration({ agent, identity }: { agent: Agent; identity: ConsoleIdentity | null }) {
  const at = agent.registered_at && Number.isFinite(Date.parse(agent.registered_at)) ? agent.registered_at : null
  return <Actor identity={identity}>{at && <>{identity && /* i18n-literal */ ", "}<Time value={at} /></>}</Actor>
}

function Claim({ agent }: { agent: Agent }) {
  const t = useT()
  const href = agent.claim_url && /^\/routines\/claim\/owner\/[a-f0-9]{32}$/.test(agent.claim_url) ? agent.claim_url : null
  return href ? <Button className="font-sans" size="sm" variant="outline" asChild><a href={href}>{t("agents.claim.action")}</a></Button>
    : <span className="text-body-sm text-muted-foreground">{t("agents.claim.pending")}</span>
}

function AgentListSkeleton() {
  const t = useT()
  return (
    <LoadingSkeleton message={t("agents.list.loading")}>
      <div className="hidden h-row items-center gap-5 border-b md:flex">
        <Skeleton className="h-2.5 w-3/20" />
        <Skeleton className="h-2.5 w-1/10" />
        <Skeleton className="h-2.5 w-3/20" />
      </div>
      {[0, 1].map((row) => (
        <div key={row} className="flex h-16 items-center gap-3 border-b md:h-row">
          <Skeleton className="size-6 rounded-md md:size-5" />
          <div className="space-y-1.5 md:w-3/20">
            <Skeleton className="h-3 w-24 max-w-full" />
            <Skeleton className="h-2.5 w-16 md:hidden" />
          </div>
          <Skeleton className="hidden h-3 w-1/10 md:block" />
          <Skeleton className="hidden h-3 w-7/50 md:block" />
          <Skeleton className="hidden h-3 w-9/50 md:block" />
          <Skeleton className="ml-auto h-2.5 w-8" />
          <Skeleton className="size-2 rounded-full" />
        </div>
      ))}
    </LoadingSkeleton>
  )
}

function AgentList({ agents, state }: { agents: Agent[]; state?: DataStateProps }) {
  const t = useT()
  const format = useFormat()
  const count = agents.length
  const agentCount = t.plural("agents.list.count", count, { count: format.number(count, { useGrouping: false }) })
  const rows = agents.map((agent) => ({ agent, identity: consoleIdentity(agent.registered_by, t) }))
  const showRegistrants = hasIndependentRegistrant(rows.map(({ identity }) => identity))
  return (
    <section aria-labelledby="registered-agents" className="mt-8">
      <div className="flex items-center justify-between gap-3">
        <h2 id="registered-agents" className="text-heading-md leading-6 font-semibold">{t("agents.list.registered")}</h2>
        {state?.kind === "loading" ? <Skeleton className="h-3 w-12" /> : !state && count > 0 && (
          <span className="text-body-sm text-muted-foreground">{agentCount}</span>
        )}
      </div>
      {state?.kind === "loading" ? <AgentListSkeleton /> : state ? <DataState {...state} /> : !count ? <DataState kind="empty" message={agentCount} /> : (
        <>
          <table className="hidden w-full table-fixed text-left text-body-sm md:table">
            <thead className="border-b text-body-sm font-medium text-muted-foreground">
              <tr>
                <th scope="col" className={showRegistrants ? "w-183/1000 py-2 font-medium" : "py-2 font-medium"}>{t("agents.field.agent")}</th>
                <th scope="col" className="w-113/1000 py-2 font-medium">{t("agents.field.kind")}</th>
                <th scope="col" className="w-167/1000 py-2 font-medium">{t("agents.field.projects")}</th>
                {showRegistrants && <th scope="col" className="py-2 font-medium">{t("agents.field.registeredBy")}</th>}
                <th scope="col" className="w-1/10 py-2 font-medium">{t("agents.field.lastSeen")}</th>
                <th scope="col" className="w-8"><span className="sr-only">{t("agents.field.status")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ agent, identity }) => {
                const projects = format.list(agent.projects, { type: "unit" })
                const heading = <><AvatarTile kind={agent.logo} avatarUrl={agent.avatar_url} />
                  <span className="min-w-0">
                    <span className="block truncate">{agent.name}</span>
                    {!showRegistrants && identity?.kind === "delegate" &&
                      <Actor identity={identity} compact className="text-label-sm font-normal text-muted-foreground" />}
                  </span>
                </>
                return <tr key={agent.id} className="relative h-row border-b hover:bg-muted/50 focus-within:bg-muted/50">
                  <td className="pr-2">
                    {agent.type === "pending" ? <span className="flex items-center gap-2 font-semibold">{heading}</span>
                      : <Link to={detailPath(agent.id)} className="flex items-center gap-2 rounded-sm font-semibold before:absolute before:inset-0">{heading}</Link>}
                  </td>
                  <td className="pr-2 text-muted-foreground">{t(agentKindLabels[agent.type], { protocol: "MCP" })}</td>
                  <td className="truncate pr-2 text-body-sm" title={projects || undefined}>{projects}</td>
                  {showRegistrants && <td className="truncate pr-2"><Registration agent={agent} identity={identity} /></td>}
                  <td className="relative">{agent.type === "pending" ? <Claim agent={agent} />
                    : <Time value={agent.last_seen} />}</td>
                  <td className="text-right"><AgentLamp state={agent.state} /></td>
                </tr>
              })}
            </tbody>
          </table>
          <ul className="md:hidden">
            {rows.map(({ agent, identity }) => {
              const kind = t(agentKindLabels[agent.type], { protocol: "MCP" })
              const heading = <><AvatarTile kind={agent.logo} avatarUrl={agent.avatar_url} /><span className="min-w-0">
                <span className="block truncate text-body-sm font-semibold">{agent.name}</span>
                <span className="block truncate text-label-sm text-muted-foreground">{agent.projects.length
                  ? t("agents.list.kindProjects", { kind, projects: format.list(agent.projects, { type: "unit" }) })
                  : kind}</span>
                {(showRegistrants || identity?.kind === "delegate") &&
                  <Actor identity={identity} compact className="text-label-sm text-muted-foreground" />}
              </span></>
              return (
                <li key={agent.id} className="relative flex items-center justify-between gap-3 border-b py-3">
                  {agent.type === "pending" ? <span className="flex min-w-0 items-center gap-3">{heading}</span>
                    : <Link to={detailPath(agent.id)} className="flex min-w-0 items-center gap-3 rounded-sm before:absolute before:inset-0">{heading}</Link>}
                  <span className="flex shrink-0 items-center gap-2 text-label-sm">
                    {agent.type === "pending" ? <span className="relative"><Claim agent={agent} /></span> : <>
                      <Time value={agent.last_seen} />
                      <AgentLamp state={agent.state} />
                    </>}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

function Overview({ agent }: { agent: Agent }) {
  const t = useT()
  const format = useFormat()
  const identity = consoleIdentity(agent.registered_by, t)
  return (
    <dl className="grid grid-cols-auto-main gap-x-5 gap-y-3 py-4 text-body-sm">
      <dt className="text-muted-foreground">{t("agents.field.kind")}</dt><dd>{t(agentKindLabels[agent.type], { protocol: "MCP" })}</dd>
      <dt className="text-muted-foreground">{t("agents.field.projects")}</dt><dd>{format.list(agent.projects, { type: "unit" })}</dd>
      {(identity || agent.registered_at) && <>
        <dt className="text-muted-foreground">{t("agents.field.registeredBy")}</dt><dd><Registration agent={agent} identity={identity} /></dd>
      </>}
      <dt className="text-muted-foreground">{t("agents.field.lastSeen")}</dt><dd className="flex items-center gap-2"><AgentLamp state={agent.state} /><Time value={agent.last_seen} /></dd>
    </dl>
  )
}

function AgentPanel({ agent, detail }: { agent: Agent; detail: AgentDetail }) {
  const t = useT()
  const format = useFormat()
  const tabs = [
    ["overview", "agents.tabs.overview"],
    ["routines", "agents.tabs.routines"],
    ["tokens", "agents.tabs.tokens"],
    ["activity", "agents.tabs.activity"],
  ] as const
  const [confirmKey, setConfirmKey] = useState<string>()
  const session = useQuery(sessionQuery)
  const client = useQueryClient()
  const navigate = useNavigate()
  const revoke = useMutation({
    mutationFn: (id: string) => requestJson(`/api/pairing/keys/${encodeURIComponent(id)}/revoke`, (data): data is { revoked: true } =>
      !!data && typeof data === "object" && "revoked" in data && data.revoked === true, { method: "POST", csrf: session.data?.csrf }),
    onSuccess: (_, id) => {
      setConfirmKey(undefined)
      toast.success(t("agents.tokens.revoked"))
      if (agent.type === "key" && agent.reference === id) void navigate("/agents", { replace: true })
      void client.invalidateQueries({ queryKey: agentListKey })
      void client.invalidateQueries({ queryKey: agentDetailKey })
    },
    onError: () => toast.error(t("agents.tokens.revokeFailed")),
  })
  const removeRoutine = useMutation({
    mutationFn: ({ name, block }: { name: string; block: string }) =>
      requestJson(`/api/routines/${encodeURIComponent(name)}/remove?${new URLSearchParams({ block })}`,
        (value): value is { removed: true } => isObject(value) && value.removed === true,
        { method: "POST", csrf: session.data?.csrf }),
    onSuccess: (_, routine) => {
      if (agent.type === "routine" && agent.reference === routine.name && agent.block === routine.block) {
        void navigate("/agents", { replace: true })
      }
      void client.invalidateQueries({ queryKey: agentListKey })
      void client.invalidateQueries({ queryKey: agentDetailKey })
      void client.invalidateQueries({ queryKey: ["tokens"] })
    },
  })

  return (
    <Tabs defaultValue="overview">
      <TabsList aria-label={t("agents.details.label")} className="gap-0.5">
        {tabs.map(([value, label]) => <TabsTrigger key={value} value={value}>{t(label)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="overview"><Overview agent={agent} /></TabsContent>
      <TabsContent value="routines">
        {detail.routines.length ? <ul className="text-body-sm">
          {detail.routines.map((routine) => <li key={`${routine.block}:${routine.name}`} className="flex flex-wrap items-center gap-2 border-b py-3">
            <span className="me-auto font-medium">{routine.name}</span>
            <span className="text-muted-foreground">{routine.primary ? routine.project
              ? t("agents.routines.projectPrimary", { project: routine.project }) : t("agents.routines.primary") : routine.project}</span>
            {routine.source === "stored" && routine.agent !== "grok" && (
              <ConfirmAction title={t("agents.routines.confirmRemove", { name: routine.name })} action={t("agents.routines.remove")} onConfirm={() => removeRoutine.mutate(routine)}>
                <Button variant="ghost" size="sm" aria-label={t("agents.routines.removeNamed", { name: routine.name })}
                  disabled={!session.data?.csrf || removeRoutine.isPending}>{t("agents.routines.remove")}</Button>
              </ConfirmAction>
            )}
          </li>)}
        </ul> : <DataState kind="empty" message={t("agents.routines.empty", { amount: format.number(0) })} />}
        {removeRoutine.isError && <p role="alert" className="mt-2 text-body-sm text-destructive">{t("agents.routines.removeFailed")}</p>}
      </TabsContent>
      <TabsContent value="tokens">{detail.keys.length ? <ul className="text-body-sm">
        {detail.keys.map((key) => <li key={key.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
          <div>
            <p className="font-mono text-mono-sm">{key.id}</p>
            <p className="text-muted-foreground">{key.project || t("agents.tokens.allProjects")}{key.created_at && <>{t("agents.tokens.added")}<Time value={key.created_at} /></>}</p>
          </div>
          {confirmKey === key.id ? <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirmKey(undefined)} disabled={revoke.isPending}>{t("agents.tokens.cancel")}</Button>
            <Button size="sm" variant="destructive" disabled={revoke.isPending || !session.data?.csrf} onClick={() => revoke.mutate(key.id)}>{t("agents.tokens.revokeToken")}</Button>
          </div> : <Button size="sm" variant="outline" onClick={() => setConfirmKey(key.id)} disabled={revoke.isPending}>{t("agents.tokens.revoke")}</Button>}
        </li>)}
      </ul> : <DataState kind="empty" message={t("agents.tokens.empty", { amount: format.number(0) })} />}</TabsContent>
      <TabsContent value="activity">{detail.audit.length ? <ul className="text-body-sm">
        {detail.audit.map((entry) => <li key={entry.id} className="flex items-center justify-between gap-3 border-b py-3">
          <span>{auditText(entry)}</span>
          <Time value={entry.at} className="shrink-0" />
        </li>)}
      </ul> : <DataState kind="empty" message={t("agents.activity.empty", { amount: format.number(0) })} />}</TabsContent>
    </Tabs>
  )
}

function AgentBackLink() {
  const t = useT()
  return (
    <Link to="/agents" className="inline-flex items-center gap-1.5 rounded-sm text-body-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} /> {t("agents.list.back")}
    </Link>
  )
}

function AgentDetailSkeleton({ loadingName = false }: { loadingName?: boolean }) {
  const t = useT()
  return (
    <LoadingSkeleton message={t("agents.details.loading")}>
      {loadingName && (
        <div className="my-4 flex h-6 items-center gap-2">
          <Skeleton className="size-6 rounded-md" />
          <Skeleton className="h-4 w-24" />
        </div>
      )}
      <div className="flex h-9 items-center gap-3 border-b sm:gap-5">
        {[0, 1, 2, 3].map((tab) => <Skeleton key={tab} className="h-3 w-10 first:ml-2" />)}
      </div>
      <div className="space-y-3 py-4">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex h-4.5 items-center gap-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-24" />
          </div>
        ))}
      </div>
    </LoadingSkeleton>
  )
}

function AgentInspector({ detail }: { detail: AgentDetail }) {
  const t = useT()
  const { agent } = detail
  const navigate = useNavigate()
  const panel = <AgentPanel key={agent.id} agent={agent} detail={detail} />
  const title = <><AvatarTile kind={agent.logo} avatarUrl={agent.avatar_url} /><span className="min-w-0 wrap-anywhere">{agent.name}</span></>

  const [desktop, setDesktop] = useState(() => matchMedia("(min-width: 48rem)").matches)
  useEffect(() => {
    const media = matchMedia("(min-width: 48rem)")
    function update() { setDesktop(media.matches) }
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return desktop ? <Sheet open title={title} onOpenChange={(open) => { if (!open) void navigate("/agents", { replace: true }) }}>{panel}</Sheet> : (
    <section aria-label={t("agents.details.label")}>
      <AgentBackLink />
      <h2 className="my-4 flex items-center gap-2 text-heading-md font-semibold">{title}</h2>
      {panel}
    </section>
  )
}

export function AgentsPage() {
  const t = useT()
  const id = useParams()["*"] ?? ""
  const query = useQuery({ queryKey: agentListKey, queryFn: ({ signal }) => listAgents(signal) })
  const registeredPath = id.includes(":")
  const registered = registeredPath ? query.data?.find((row) => row.id === id && row.type !== "pending") : undefined
  const detail = useQuery({
    queryKey: [...agentDetailKey, id],
    queryFn: ({ signal }) => getAgentDetail(registered ?? id, signal),
    enabled: Boolean(id) && (!registeredPath || !query.isPending),
  })
  const state: DataStateProps | undefined = query.isPending ? { kind: "loading" } : query.isError ? {
    kind: "error", message: t("agents.list.unavailable"), onRetry: () => void query.refetch(),
  } : undefined
  return (
    <>
      <div className={detail.data || (id && detail.isPending) ? "hidden pt-2 md:block" : "pt-2"}>
        <AgentSetup agents={query.data ?? []} />
        <AgentList agents={query.data ?? []} state={state} />
      </div>
      {id && detail.isPending && (
        <section aria-label={t("agents.details.label")}>
          <AgentBackLink />
          <AgentDetailSkeleton loadingName />
        </section>
      )}
      {detail.data && <AgentInspector detail={detail.data} />}
      {id && detail.isError && <DataState kind="error" message={t("agents.details.unavailable")} onRetry={() => void detail.refetch()} />}
      {id && detail.data === null && <DataState kind="empty" message={t("agents.details.unknown")} />}
    </>
  )
}
