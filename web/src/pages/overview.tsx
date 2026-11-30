import { useLayoutEffect, useRef } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronRight, Copy } from "lucide-react"
import { Link, useLocation } from "react-router-dom"
import { toast } from "sonner"
import { PRODUCT_NAME } from "@/app/brand"
import { Lamp } from "@/components/console/lamp"
import { DataState } from "@/components/data-state"
import { LoadingSkeleton, Skeleton } from "@/components/loading-skeleton"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import { formatServerMessage } from "@/i18n/runtime"
import { boardQuery, boardStateLabel, endpointLabel, type Board } from "@/pages/overview/data"
import { useFormat, useT } from "../i18n"

type Project = Board["projects"][number]
const desktopProjectGrid = "grid-cols-overview"
const compactProjectGrid = "grid-cols-overview-compact"

function Fan({ count, side, compact = false }: { count: number; side: "left" | "right"; compact?: boolean }) {
  if (!count) return <div aria-hidden />
  const step = compact ? 32 : 40
  const height = count * step
  const center = height / 2
  const start = side === "left" ? 0 : 100
  const end = side === "left" ? 100 : 0
  const strokeClass = side === "left" ? "stroke-cord-intake fill-cord-intake" : "stroke-cord-route fill-cord-route"
  return (
    <svg
      aria-hidden
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      className={`block w-full self-center overflow-visible ${strokeClass}`}
      style={{ height }}
    >
      {Array.from({ length: count }, (_, i) => {
        const y = step * (i + 0.5)
        return (
          <g key={i}>
            <path
              d={`M ${start},${y} C 52,${y} 48,${center} ${end},${center}`}
              fill="none"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={`M ${start},${y} h ${side === "left" ? 0.01 : -0.01}`}
              fill="none"
              strokeLinecap="round"
              strokeWidth="8"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )
      })}
    </svg>
  )
}

function ProjectSummary({ project }: { project: Project }) {
  const t = useT()
  const format = useFormat()
  return (
    <Link
      to={`/projects/${encodeURIComponent(project.slug)}`}
      className="group flex min-h-42 min-w-0 flex-col self-center rounded-lg bg-surface-sunken px-4 py-3.5 hover:bg-border"
    >
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-heading-md">{project.name}</h2>
          <span className="block truncate text-body-sm text-muted-foreground">{project.slug}</span>
        </div>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle-foreground group-hover:text-foreground" />
      </div>
      <dl className="mt-auto space-y-1.5 text-body-sm">
        {[
          [t("project.facts.turnCap"), project.turn_cap == null
            ? t("project.facts.off") : format.number(project.turn_cap, { useGrouping: false })],
          [t("project.facts.memory"), t.plural("project.facts.noteCount", project.memory_count,
            { count: format.number(project.memory_count, { useGrouping: false }) })],
          [t("overview.project.open"), t.plural("overview.project.conversations", project.open_count,
            { count: format.number(project.open_count, { useGrouping: false }) })],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-mono text-mono-sm">{value}</dd>
          </div>
        ))}
      </dl>
    </Link>
  )
}

function SourceList({ project, compact = false }: { project: Project; compact?: boolean }) {
  const t = useT()
  if (!project.sources.length) return <div aria-hidden />
  return (
    <ul className="min-w-0 self-center">
      {project.sources.map((item) => (
        <li
          key={item.id}
          className={`flex min-w-0 items-center justify-end gap-2 font-mono text-mono-md ${compact ? "h-8 pr-3" : "h-10 pr-5"}`}
          title={formatServerMessage(t, item.detail, item.detail_key, item.detail_args) ?? undefined}
        >
          <LogoTile kind={item.kind} className={compact ? "size-5" : undefined} />
          <span className="truncate">{endpointLabel(t, item, compact)}</span>
        </li>
      ))}
    </ul>
  )
}

function AgentList({ project, compact = false }: { project: Project; compact?: boolean }) {
  const t = useT()
  const format = useFormat()
  if (!project.agents.length) return <div aria-hidden />
  return (
    <ul className="min-w-0 self-center">
      {project.agents.map((agent) => {
        const label = endpointLabel(t, agent)
        return (
          <li key={agent.id} className={`flex min-w-0 items-center ${compact ? "h-8 gap-1.5 pl-3" : "h-10 gap-2.5 pl-5"}`}>
            <LogoTile kind={agent.kind} avatarUrl={agent.avatar_url ?? null} className={compact ? "size-5" : undefined} />
            <span className="truncate text-label-sm" title={label}>{label}</span>
            {!compact && (
              <>
                <span className="shrink-0 text-body-sm text-muted-foreground">
                  {formatServerMessage(t, agent.role, agent.role_key, agent.role_args)}
                </span>
                <span className="ml-auto truncate text-right text-body-sm text-muted-foreground">
                  {(agent.by || agent.at) && (
                    <>
                      {agent.by && t("project.by", { actor: endpointLabel(t, agent.by) })}{agent.by && agent.at && /* i18n-literal */ ", "}
                      {agent.at && <time dateTime={agent.at}>{Number.isFinite(Date.parse(agent.at))
                        ? format.date(agent.at, { month: "short", day: "numeric" }) : t("project.date.invalid")}</time>}
                    </>
                  )}
                </span>
                <span className="flex w-2.5 shrink-0 justify-center">
                  {agent.state && <Lamp state={agent.state} label={boardStateLabel(t, agent.state, agent)} />}
                </span>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function ProjectRow({ project }: { project: Project }) {
  const t = useT()
  const format = useFormat()
  return (
    <li className="border-b border-border">
      <div className={`hidden py-6 lg:grid ${desktopProjectGrid}`}>
        <SourceList project={project} />
        <Fan count={project.sources.length} side="left" />
        <ProjectSummary project={project} />
        <Fan count={project.agents.length} side="right" />
        <AgentList project={project} />
      </div>
      <div className="space-y-2 py-4 lg:hidden">
        <Link
          to={`/projects/${encodeURIComponent(project.slug)}`}
          className="console-pressable flex min-h-8 min-w-0 items-center gap-2 rounded-sm"
        >
          <h2 className="truncate text-heading-md">{project.name}</h2>
          <span className="truncate text-body-sm text-muted-foreground">{project.slug}</span>
          <span className="ml-auto shrink-0 text-body-sm text-muted-foreground">{t("overview.project.openCount",
            { count: format.number(project.open_count, { useGrouping: false }) })}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle-foreground" />
        </Link>
        {(project.sources.length > 0 || project.agents.length > 0) && (
          <div className={`relative grid ${compactProjectGrid}`}>
            <SourceList project={project} compact />
            <Fan count={project.sources.length} side="left" compact />
            <Fan count={project.agents.length} side="right" compact />
            <AgentList project={project} compact />
            <span aria-hidden className="absolute top-1/2 left-1/2 size-2.5 -translate-1/2 rounded-full bg-foreground" />
          </div>
        )}
        {!project.sources.length && !project.agents.length && <p className="text-body-sm text-muted-foreground">{t("overview.unrouted")}</p>}
      </div>
    </li>
  )
}

function Runtime({ runtime }: { runtime: Board["runtime"] }) {
  const t = useT()
  const format = useFormat()
  const url = runtime.mcp_url ? new URL(runtime.mcp_url, location.origin) : null
  const seconds = runtime.uptime_seconds
  const [count, unit] = seconds >= 86_400 ? [Math.floor(seconds / 86_400), "overview.runtime.days"] as const
    : seconds >= 3_600 ? [Math.floor(seconds / 3_600), "overview.runtime.hours"] as const
    : seconds >= 60 ? [Math.floor(seconds / 60), "overview.runtime.minutes"] as const
    : [seconds, "overview.runtime.seconds"] as const
  const uptime = t.plural(unit, count, { count: format.number(count, { useGrouping: false }) })
  const copyUrl = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url.href)
      toast.success(t("overview.runtime.urlCopied", { protocol: "MCP" }))
    } catch {
      toast.error(t("overview.runtime.urlCopyFailed", { protocol: "MCP" }))
    }
  }
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <Lamp state={runtime.online ? "on" : "off"} label={t(runtime.online
          ? "overview.runtime.available" : "overview.runtime.unavailable", { protocol: "MCP" })} />
        {url ? (
          <span className="truncate font-mono text-mono-md" title={url.href}>{url.host}{url.pathname}</span>
        ) : (
          <span className="text-body-sm text-muted-foreground">{t(runtime.online
            ? "overview.runtime.urlUnavailable" : "overview.runtime.setupRequired", { protocol: "MCP" })}</span>
        )}
        {url && (
          <Button variant="ghost" onClick={() => void copyUrl()} className="ml-auto sm:ml-0" aria-label={t("overview.runtime.copyUrl", { protocol: "MCP" })}>
            <Copy aria-hidden /><span className="hidden sm:inline">{t("overview.runtime.copy")}</span>
          </Button>
        )}
      </div>
      <div className="hidden min-w-0 items-center gap-3 text-body-sm text-muted-foreground lg:flex">
        {runtime.version && <span>{PRODUCT_NAME} <span className="font-mono text-mono-sm">{runtime.version}</span></span>}
        <span className="truncate font-mono text-mono-sm" title={runtime.host}>{runtime.host}</span>
        <span>{t("overview.runtime.uptime", { duration: uptime })}</span>
      </div>
    </div>
  )
}

function OverviewSkeleton() {
  const t = useT()
  return (
    <LoadingSkeleton message={t("overview.loading", { product: PRODUCT_NAME })}>
      <div className="flex min-h-9 items-center gap-3.5">
        <Skeleton className="size-2 rounded-full" />
        <Skeleton className="h-3 w-36 max-w-1/2" />
        <Skeleton className="ml-auto hidden h-3 w-32 lg:block" />
      </div>
      <div className="mt-3 border-b lg:mt-5">
        <div className={`hidden items-center py-6 lg:grid ${desktopProjectGrid}`}>
          <Skeleton className="mr-5 h-3 w-20 justify-self-end" />
          <div className="col-start-3 flex min-h-42 flex-col gap-2 rounded-lg bg-surface-sunken px-4 py-3.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-14" />
            <div className="mt-auto space-y-3">
              {[0, 1, 2].map((row) => <Skeleton key={row} className="h-3 w-full" />)}
            </div>
          </div>
          <Skeleton className="col-start-5 ml-5 h-3 w-24" />
        </div>
        <div className="space-y-2 py-4 lg:hidden">
          <div className="flex h-8 items-center gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-12" />
            <Skeleton className="ml-auto h-3 w-12" />
          </div>
          <div>
            {[0, 1].map((row) => (
              <div key={row} className={`grid h-8 items-center ${compactProjectGrid}`}>
                <div className="flex items-center justify-end gap-2 pr-3">
                  <Skeleton className="size-5 rounded-md" />
                  <Skeleton className="h-3 w-12 max-w-1/2" />
                </div>
                <div className="col-start-4 flex items-center gap-1.5 pl-3">
                  <Skeleton className="size-5 rounded-md" />
                  <Skeleton className="h-3 w-12 max-w-1/2" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingSkeleton>
  )
}

export function OverviewPage() {
  const t = useT()
  const format = useFormat()
  const board = useQuery(boardQuery)
  const { hash, key } = useLocation()
  const projectList = useRef<HTMLUListElement>(null)
  const hasProjects = Boolean(board.data?.projects.length)
  useLayoutEffect(() => {
    if (hash === "#projects" && hasProjects) projectList.current?.scrollIntoView({ behavior: "instant" })
  }, [hash, key, hasProjects])

  if (board.isPending) return <OverviewSkeleton />
  if (board.isError) return <DataState kind="error" message={t("overview.unavailable")} onRetry={() => void board.refetch()} />

  return (
    <div>
      <Runtime runtime={board.data.runtime} />
      {board.data.projects.length > 0 ? (
        <ul ref={projectList} id="projects" className="mt-3 lg:mt-5" aria-label={t("overview.projects.label")}>
          {board.data.projects.map((project) => <ProjectRow key={project.slug} project={project} />)}
        </ul>
      ) : (
        <DataState kind="empty" message={t("overview.projects.empty", { count: format.number(0) })} />
      )}
      {board.data.unassigned.length > 0 && (
        <section className="flex flex-wrap items-center gap-4 py-5 text-body-sm text-muted-foreground" aria-labelledby="unassigned-heading">
          <h2 id="unassigned-heading">{t("overview.unrouted")}</h2>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {board.data.unassigned.map((item) => (
              <li key={item.id} className="flex items-center gap-2" title={formatServerMessage(t, item.detail, item.detail_key, item.detail_args) ?? undefined}>
                <LogoTile kind={item.kind} avatarUrl={item.avatar_url ?? null} className="size-5" />
                <span>{endpointLabel(t, item, true)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
