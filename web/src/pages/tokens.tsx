import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import { toast } from "sonner"
import { Actor } from "@/components/console/actor"
import { Lamp } from "@/components/console/lamp"
import { ConfirmAction } from "@/components/console/confirm-action"
import { DataState } from "@/components/data-state"
import { Disclosure } from "@/components/disclosure"
import { LoadingSkeleton, Skeleton } from "@/components/loading-skeleton"
import { LogoTile } from "@/components/logo-tile"
import { Time } from "@/components/time"
import { Button } from "@/components/ui/button"
import { agentToolKind, agentToolLabel } from "@/lib/agent-identity"
import { isObject, requestJson, sessionQuery } from "@/lib/api"
import { consoleIdentity, hasIndependentRegistrant, isIdentityInput, type ConsoleIdentity, type IdentityInput } from "@/lib/console-identity"
import { connectorKind } from "@/lib/connector-kind"
import { cn } from "@/lib/utils"
import { useFormat, useT } from "../i18n"
import { formatServerMessage, type ServerMessageFields, type Translate } from "../i18n/runtime"

type Credential = ServerMessageFields<"name"> & {
  id: string
  name: string
  label: string
  kind: string
  used_by: string[]
  registrant?: IdentityInput | null
}

type Waiting = Credential & ServerMessageFields<"asked_by"> & {
  asked_by: string | null
  requested_at: string | null
  expires_at: string | null
}

type Stored = Credential & ServerMessageFields<"added_by"> & {
  added_by: string | null
  added_at: string | null
  revoke_id: string | null
  routine_block?: string
  memory_scopes?: string[]
}

type Tokens = { waiting: Waiting[]; stored: Stored[] }

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string"
}

function timestamp(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && Number.isFinite(Date.parse(value)))
}

function isCredential(value: unknown): value is Credential & Record<string, unknown> {
  return isObject(value) && typeof value.id === "string" && typeof value.name === "string"
    && typeof value.label === "string" && typeof value.kind === "string"
    && Array.isArray(value.used_by) && value.used_by.every((entry) => typeof entry === "string")
    && isIdentityInput(value.registrant)
}

function isTokens(value: unknown): value is Tokens {
  return isObject(value) && Array.isArray(value.waiting) && Array.isArray(value.stored)
    && value.waiting.every((row) => isCredential(row) && nullableText(row.asked_by)
      && timestamp(row.requested_at) && timestamp(row.expires_at))
    && value.stored.every((row) => isCredential(row) && nullableText(row.added_by)
      && timestamp(row.added_at) && (row.revoke_id === null || typeof row.revoke_id === "string")
      && (row.routine_block === undefined || typeof row.routine_block === "string")
      && (row.memory_scopes === undefined || (Array.isArray(row.memory_scopes) && row.memory_scopes.every((scope) => typeof scope === "string"))))
}

const queryKey = ["tokens"] as const

function credentialName(row: Credential, t: Translate) {
  return formatServerMessage(t, row.name, row.name_key, row.name_args)
}

function memoryScopeLabel(scope: string, t: Translate) {
  if (scope === "general") return t("tokens.scope.general")
  if (scope.startsWith("agent:")) return t("tokens.scope.agent", { name: scope.slice(6) })
  return scope.replace(/^project:/, "")
}

function TokenName({ row, registrant }: { row: Stored; registrant: ConsoleIdentity | null }) {
  const t = useT()
  return (
    <span className="flex items-center gap-2">
      <LogoTile kind={row.revoke_id ? agentToolKind(row.label) ?? connectorKind(row.label) ?? row.kind : row.kind} />
      <span className="min-w-0 wrap-anywhere">
        <span className="block">{t("tokens.identity", { name: credentialName(row, t), label: agentToolLabel(row.label) })}</span>
        {registrant?.kind === "delegate" && <Actor identity={registrant} compact className="text-label-sm text-muted-foreground" />}
      </span>
    </span>
  )
}

function RevokeKey({ label, disabled, pending, onRevoke }: {
  label: string
  disabled: boolean
  pending: boolean
  onRevoke: () => void
}) {
  const t = useT()
  return (
    <ConfirmAction title={t("tokens.revoke.confirm")} subject={label} action={t("tokens.revoke.action")} onConfirm={onRevoke}>
      <Button size="sm" variant="ghost" className="token-table-action max-md:min-h-8 max-md:pr-0" disabled={disabled}
        aria-label={t("tokens.revoke.accessKeyFor", { label })}>
        {pending ? t("tokens.revoke.pending") : t("tokens.revoke.action")}
      </Button>
    </ConfirmAction>
  )
}

export function TokensPage() {
  const t = useT()
  const format = useFormat()
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const tokens = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestJson("/api/tokens", isTokens, { signal }),
    refetchInterval: 30_000,
  })
  const revoke = useMutation({
    mutationFn: (id: string) => requestJson(
      `/api/pairing/keys/${encodeURIComponent(id)}/revoke`,
      (value): value is { revoked: true } => isObject(value) && value.revoked === true,
      { method: "POST", csrf: session?.csrf },
    ),
    onSuccess: () => toast.success(t("tokens.revoke.done")),
    onError: () => toast.error(t("tokens.revoke.failed")),
    onSettled: () => client.invalidateQueries({ queryKey }),
  })
  const removeScope = useMutation({
    mutationFn: ({ id, scope }: { id: string; scope: string }) => requestJson(
      `/api/pairing/keys/${encodeURIComponent(id)}/memory/remove`,
      (data): data is { removed: boolean } => isObject(data) && typeof data.removed === "boolean",
      { method: "POST", csrf: session?.csrf, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope }) },
    ),
    onSuccess: () => client.invalidateQueries({ queryKey }),
    onError: () => toast.error(t("tokens.scope.removeFailed")),
  })
  const removeRoutine = useMutation({
    mutationFn: ({ label, routine_block }: Stored) => requestJson(
      `/api/routines/${encodeURIComponent(label)}/remove?${new URLSearchParams({ block: routine_block ?? "" })}`,
      (data): data is { removed: true } => isObject(data) && data.removed === true,
      { method: "POST", csrf: session?.csrf },
    ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey })
      void client.invalidateQueries({ queryKey: ["registered-agents"] })
    },
  })

  if (!tokens.isPending && !tokens.data) return <DataState kind="error" message={t("tokens.unavailable")} onRetry={() => void tokens.refetch()} />

  const waiting = tokens.data?.waiting ?? []
  const stored = (tokens.data?.stored ?? []).map((row) => {
    const identity = row.registrant === undefined ? { source: row.added_by } : row.registrant ?? {}
    const name = formatServerMessage(t, null, row.added_by_key, row.added_by_args)
    return { row, identity: consoleIdentity(name ? { ...identity, name } : identity, t) }
  })
  const showRegistrants = hasIndependentRegistrant(stored.map(({ identity }) => identity))

  return (
    <div className="space-y-8 pt-2">
      <section aria-labelledby="waiting-tokens">
        <h2 id="waiting-tokens" className="text-heading-md">{t("tokens.requests.heading")}</h2>
        {tokens.isPending ? (
          <div aria-hidden="true" className="mt-2 flex h-16 items-center gap-3 border-b">
            <Skeleton className="size-7 rounded-md" />
            <div className="min-w-0 space-y-1.5">
              <Skeleton className="h-3 w-28 max-w-full" />
              <Skeleton className="h-2.5 w-20 max-w-full" />
            </div>
            <Skeleton className="ml-auto h-2.5 w-16" />
          </div>
        ) : waiting.length === 0
          ? <DataState kind="empty" message={t.plural("tokens.requests.count", waiting.length)} />
          : <ul className="mt-2">
              {waiting.map((row) => {
                const agents = format.list(row.used_by, { style: "narrow" })
                const registrant = row.registrant === undefined ? { source: row.asked_by } : row.registrant ?? {}
                const name = formatServerMessage(t, null, row.asked_by_key, row.asked_by_args)
                const identity = consoleIdentity(name ? { ...registrant, name } : registrant, t)
                const usage = row.used_by.length ? t("tokens.requests.for", { agents }) : null
                const [beforeActor, afterActor] = t(row.used_by.length ? "tokens.requests.askedByFor" : "tokens.requests.askedBy").split("{agent}")
                return (
                  <li key={row.id} className="grid min-h-16 gap-x-4 gap-y-1.5 border-b py-3 md:grid-cols-fill-auto md:items-center">
                    <div className="flex min-w-0 items-center gap-2">
                      <LogoTile kind={row.kind} className="size-7" />
                      <div className="min-w-0">
                        <p className="text-body-sm font-semibold wrap-anywhere">{t("tokens.identity", { name: credentialName(row, t), label: row.label })}</p>
                        {(identity || usage || row.requested_at) && <p className="flex flex-wrap items-center gap-x-2 text-body-sm leading-5 text-muted-foreground wrap-anywhere">
                          {identity ? <span>
                            {beforeActor.replace("{agents}", () => agents)}
                            <Actor identity={identity} compact />
                            {afterActor?.replace("{agents}", () => agents)}
                          </span> : usage && <span>{usage}</span>}
                          <Time value={row.requested_at} />
                        </p>}
                      </div>
                    </div>
                    <span className="ml-9 flex items-center gap-2 text-label-sm text-muted-foreground md:ml-0" title={row.expires_at
                      ? t("tokens.requests.expires", { time: format.time(row.expires_at, { hour: "numeric", minute: "2-digit" }) })
                      : undefined}>
                      <Lamp state="off" />{" "}{t("tokens.requests.openLink")}
                    </span>
                  </li>
                )
              })}
            </ul>}
      </section>
      <section aria-labelledby="stored-tokens">
        <h2 id="stored-tokens" className="text-heading-md">{t("tokens.stored.heading")}</h2>
        {tokens.isPending ? (
          <LoadingSkeleton message={t("tokens.stored.loading")} className="mt-2">
            <div className="hidden h-7 items-start gap-5 border-b md:flex">
              {[0, 1, 2, 3, 4, 5].map((column) => <Skeleton key={column} className="h-2.5 w-3/25" />)}
            </div>
            {[0, 1].map((row) => (
              <div key={row} className="flex h-18 flex-col justify-center gap-2 border-b md:h-12 md:flex-row md:items-center md:justify-start md:gap-4">
                <div className="flex items-center gap-2 md:w-9/50">
                  <Skeleton className="size-6 rounded-md" />
                  <Skeleton className="h-3 w-24 max-w-1/2" />
                  <Skeleton className="ml-auto h-2.5 w-7 md:hidden" />
                </div>
                <Skeleton className="hidden h-2.5 w-3/25 md:block" />
                <Skeleton className="h-3 w-24 md:w-1/5" />
                <Skeleton className="hidden h-3 w-3/25 md:block" />
                <Skeleton className="hidden h-2.5 w-2/25 md:block" />
              </div>
            ))}
          </LoadingSkeleton>
        ) : stored.length === 0
          ? <DataState kind="empty" message={t.plural("tokens.stored.count", stored.length)} />
          : <table className="mt-2 w-full text-left text-body-sm md:table-fixed" aria-labelledby="stored-tokens" role="table">
              <thead className="sr-only md:not-sr-only md:table-header-group" role="rowgroup">
                <tr className="border-b text-body-sm text-muted-foreground" role="row">
                  <th scope="col" className="w-7/25 pb-2 font-medium">{t("tokens.stored.name")}</th>
                  <th scope="col" className="w-14 pb-2 font-medium">{t("tokens.stored.value")}</th>
                  <th scope="col" className="pb-2 font-medium">{t("tokens.stored.usedBy")}</th>
                  <th scope="col" className="w-11/50 pb-2 font-medium">{t("tokens.stored.memoryAccess")}</th>
                  {showRegistrants && <th scope="col" className="w-3/25 pb-2 font-medium">{t("tokens.stored.addedBy")}</th>}
                  <th scope="col" className="w-1/10 pb-2 font-medium">{t("tokens.stored.added")}</th>
                  <th scope="col" className="w-20"><span className="sr-only">{t("tokens.stored.actions")}</span></th>
                </tr>
              </thead>
              <tbody className="block md:table-row-group" role="rowgroup">
                {stored.map(({ row, identity }) => {
                  const id = row.revoke_id
                  const agents = format.list(row.used_by, { style: "narrow" })
                  const [beforeActor, afterActor] = t("tokens.stored.addedByAgent").split("{agent}")
                  return (
                    <tr key={row.id} className="grid grid-cols-fill-auto items-center gap-x-4 gap-y-1 border-b py-3 md:table-row md:h-12" role="row">
                      <th scope="row" className="min-w-0 font-normal md:py-2 md:pr-4"><TokenName row={row} registrant={showRegistrants ? null : identity} /></th>
                      <td className="justify-self-end text-mono-sm text-muted-foreground md:pr-4" role="cell">
                        <span aria-hidden>{/* i18n-literal */ "••••"}</span><span className="sr-only">{t("tokens.stored.hidden")}</span>
                      </td>
                      <td className={cn("col-span-2 wrap-anywhere text-muted-foreground max-md:pl-8 md:pr-4 md:text-foreground", !row.used_by.length && "max-md:hidden")} role="cell">
                        {row.used_by.length > 0 && (
                          <>
                            <span className="md:sr-only">{t("tokens.stored.usedByAgents", { agents })}</span>
                            <span className="hidden md:inline" aria-hidden>{agents}</span>
                          </>
                        )}
                      </td>
                      <td className={cn("col-span-2 max-md:pl-8 md:pr-4", !row.memory_scopes && "max-md:hidden")} role="cell">
                        {row.memory_scopes && (
                          <div className="grid justify-items-start">
                            <span className="text-muted-foreground md:sr-only">{t("tokens.stored.memoryAccess")}</span>
                            {row.memory_scopes.length === 0 && (
                              <span className="text-muted-foreground">{t.plural("tokens.scope.count", row.memory_scopes.length)}</span>
                            )}
                            {row.memory_scopes.map((scope) => {
                              const label = memoryScopeLabel(scope, t)
                              return (
                                <div key={scope} className="inline-flex max-w-full items-center gap-1">
                                  <span className="min-w-0 wrap-anywhere">{label}</span>
                                  {id && <ConfirmAction title={t("tokens.scope.confirmRemove", { scope: label })} subject={row.label} action={t("tokens.remove")}
                                    onConfirm={() => removeScope.mutate({ id, scope })}>
                                    <Button size="icon" variant="ghost" className="size-8 shrink-0"
                                      aria-label={t("tokens.scope.removeFrom", { scope: label, label: row.label })} title={t("tokens.scope.remove")}
                                      disabled={!session?.csrf || removeScope.isPending}><X aria-hidden strokeWidth={1.5} /></Button>
                                  </ConfirmAction>}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </td>
                      {showRegistrants && <td className={cn("col-span-2 wrap-anywhere text-muted-foreground max-md:pl-8 md:pr-4 md:text-foreground", !identity && "max-md:hidden")} role="cell">
                        {identity && <>
                          {beforeActor && <span className="md:sr-only">{beforeActor}</span>}
                          <Actor identity={identity} />
                          {afterActor && <span className="md:sr-only">{afterActor}</span>}
                        </>}
                      </td>}
                      <td className={cn("text-body-sm text-muted-foreground max-md:pl-8 md:pr-2", !row.added_at && "max-md:hidden")} role="cell">
                        <Time value={row.added_at} />
                      </td>
                      <td className={cn("col-start-2 justify-self-end text-right", !row.revoke_id && !row.routine_block && "max-md:hidden")} role="cell">
                        {id && <RevokeKey
                          label={row.label}
                          disabled={!session?.csrf || revoke.isPending}
                          pending={revoke.isPending && revoke.variables === id}
                          onRevoke={() => revoke.mutate(id)}
                        />}
                        {row.routine_block && (
                          <ConfirmAction title={t("tokens.routine.confirmRemove")} subject={row.label} action={t("tokens.remove")} onConfirm={() => removeRoutine.mutate(row)}>
                            <Button size="sm" variant="ghost" className="token-table-action" disabled={!session?.csrf || removeRoutine.isPending}
                              aria-label={t("tokens.routine.removeNamed", { label: row.label })}>{t("tokens.remove")}</Button>
                          </ConfirmAction>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>}
        {removeRoutine.isError && <p role="alert" className="mt-2 text-body-sm text-destructive">{t("tokens.routine.removeFailed")}</p>}
      </section>
      {session?.csrf && (
        <Disclosure summary={t("settings.pairing.code")} className="space-y-3">
          <form method="post" action="/pairing/code" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="csrf" value={session.csrf} />
            <label className="grid gap-1 text-body-sm">{t("tokens.pairing.agentName")}
              <input name="agent" required pattern="[a-z0-9][a-z0-9\-]{0,39}" className="rounded-md border bg-surface px-2 py-1" />
            </label>
            <label className="grid gap-1 text-body-sm">{t("tokens.pairing.project")}
              <input name="project" className="rounded-md border bg-surface px-2 py-1" />
            </label>
            <Button type="submit">{t("tokens.pairing.createCode")}</Button>
          </form>
        </Disclosure>
      )}
    </div>
  )
}
