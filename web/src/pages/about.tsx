import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronRight, ExternalLink } from "lucide-react"
import { Link } from "react-router-dom"
import { PRODUCT_NAME } from "@/app/brand"
import { CopyButton } from "@/components/copy-button"
import { DataState } from "@/components/data-state"
import { SwbIcon } from "@/components/swb-icon"
import { Button } from "@/components/ui/button"
import { useIssueReport } from "@/lib/issue-report"
import { isObject, requestJson, sessionQuery, SignedOutError } from "@/lib/api"
import { requestUpdate, updateQuery } from "@/lib/console-update"
import { useFormat, useLocale, useT } from "../i18n"
import { formatServerMessage, type MessageKey } from "../i18n/runtime"

const repository = "https://github.com/ZhehanZhang/SwB"
const mainFiles = `${repository}/blob/main`
const openSourceLinks = [
  ["about.links.license", "Apache-2.0", `${mainFiles}/LICENSE`],
  ["about.links.repository", "github.com/ZhehanZhang/SwB", repository],
  ["about.links.contributing", "", `${mainFiles}/CONTRIBUTING.md`],
  ["about.links.codeOfConduct", "", `${mainFiles}/CODE_OF_CONDUCT.md`],
  ["about.links.website", "swb.one", "https://swb.one"],
] as const
const projectLinks = [
  ["about.links.docs", "README.md", `${mainFiles}/README.md`],
  ["about.links.securityPolicy", "", `${mainFiles}/SECURITY.md`],
] as const

type About = {
  version: string
  commit: string
  build_date: string
  blocks: { name: string; id: string; version: string | null }[]
}

function isAbout(value: unknown): value is About {
  return isObject(value) && typeof value.version === "string" && typeof value.commit === "string"
    && typeof value.build_date === "string" && Array.isArray(value.blocks)
    && value.blocks.every((block: unknown) => isObject(block) && typeof block.name === "string"
      && typeof block.id === "string" && (block.version === null || typeof block.version === "string"))
}

const row = "grid min-h-row grid-cols-about items-center border-b py-2 md:min-h-row md:grid-cols-about-wide"
const label = "pe-3 wrap-anywhere text-muted-foreground"
const value = "wrap-anywhere font-mono text-mono-sm"
const link = `${row} group`
const aboutKey = ["about"] as const
const updateHelp = /^https:\/\/swb\.one\/docs\/(?:v[0-9]+\.[0-9]+(?:\.[0-9]+)?\/)?updating$/
const updateErrors = new Map<string, MessageKey>([
  ["check_failed", "about.update.checkFailed"],
  ["verification_failed", "about.update.verificationFailed"],
  ["rolled_back", "about.update.rolledBack"],
  ["apply_failed", "about.update.applyFailed"],
  ["apply_stalled", "about.update.stalled"],
])

function UpdateRow({ csrf, version }: { csrf: string | null; version: string }) {
  const t = useT()
  const { locale } = useLocale()
  const client = useQueryClient()
  const update = useQuery(updateQuery)
  const status = update.data
  const apply = useMutation({
    mutationFn: requestUpdate,
    onSuccess: async next => {
      await client.cancelQueries({ queryKey: updateQuery.queryKey })
      client.setQueryData(updateQuery.queryKey, next)
    },
  })
  const current = status?.current
  useEffect(() => {
    if (current && current !== version) void client.invalidateQueries({ queryKey: aboutKey })
  }, [client, current, version])

  const cause = status?.reason ? updateErrors.get(status.reason) : undefined
  const error = apply.isError && !(apply.error instanceof SignedOutError) ? t("about.update.requestFailed")
    : cause && t(cause)
  const guide = status && updateHelp.test(status.help_url) ? status.help_url : "https://swb.one/docs/operate#backups-and-upgrades"
  const guideUrl = locale === "en" ? guide : guide.replace("/docs/", `/${locale}/docs/`)
  const upToDate = apply.isSuccess && status && !status.available && !status.started && status.reason === null
  const action = formatServerMessage(t, status?.action, status?.action_key, status?.action_args)
  return (
    <div className={row}>
      <dt className={label}>{t("about.update.label")}</dt>
      <dd className="col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {update.isPending ? <span role="status">{t("about.update.loading")}</span> : !status ? (
          <>
            <span role="alert">{t("about.update.unavailable")}</span>
            <Button variant="outline" size="sm" onClick={() => void update.refetch()}>{t("about.update.retry")}</Button>
          </>
        ) : (
          <>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {status.available && <span className={value}>{status.available}</span>}
              {error ? <span role="alert">{error}</span> : upToDate && <span role="status">{t("about.update.upToDate")}</span>}
              {status.available && !status.can_apply && !status.started && action && (
                <span className={value}>{action}</span>
              )}
            </span>
            {status.started ? <span role="status">{status.reason === "idle" ? t("about.update.queued") : t("about.update.running")}</span>
              : !status.available || status.can_apply ? (
                <Button variant="outline" size="sm" disabled={!csrf || apply.isPending}
                  onClick={() => { if (csrf) apply.mutate(csrf) }}>
                  {apply.isPending ? t("about.update.checking") : status.available ? t("about.update.label") : t("about.update.checkAndUpdate")}
                </Button>
              ) : (
                <a className="shrink-0 hover:underline" href={guideUrl} target="_blank" rel="noreferrer">{t("about.update.guide")}</a>
              )}
          </>
        )}
      </dd>
    </div>
  )
}

function ExternalLinks({ links }: { links: readonly (readonly [MessageKey, string, string])[] }) {
  const t = useT()
  return links.map(([key, detail, href]) => {
    const title = t(key)
    return (
      <li key={key}>
        <a className={link} href={href} target="_blank" rel="noreferrer" aria-label={detail ? t("about.links.withDetail", { title, detail }) : title}>
          <span className={label}>{title}</span>
          <span className={`${value} pe-2 group-hover:underline`}>{detail}</span>
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </li>
    )
  })
}

export function AboutPage() {
  const t = useT()
  const format = useFormat()
  const { locale } = useLocale()
  const unknown = t("about.build.unknown")
  const { data: session } = useQuery(sessionQuery)
  const reportIssue = useIssueReport()
  const about = useQuery({
    queryKey: aboutKey,
    queryFn: ({ signal }) => requestJson("/api/about", isAbout, { signal }),
    staleTime: Infinity,
  })
  const commit = about.data?.commit
  const hasCommit = !!commit && /^[a-f0-9]{7,64}$/.test(commit)

  function buildDate(value: string) {
    if (value === "unknown") return unknown
    const hasTime = value.includes("T")
    if (!hasTime && (locale === "en" || !/^\d{4}-\d{2}-\d{2}$/.test(value))) return value
    const timestamp = Date.parse(value)
    if (Number.isNaN(timestamp)) return value
    if (locale === "en") return `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`
    return format.date(timestamp, {
      year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC",
      ...(hasTime && { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" }),
    })
  }

  return (
    <div className="w-full max-w-276 space-y-6 text-body-sm md:space-y-8 md:pt-2">
      <header className="flex items-start gap-3 md:gap-4">
        <SwbIcon className="size-10 shrink-0 md:size-12" />
        <div className="space-y-1">
          <p className="font-display text-display-lg">{PRODUCT_NAME}</p>
          <p className="text-foreground">{t("about.tagline")}</p>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-x-16">
        <div className="min-w-0 space-y-6 md:space-y-8">
          <section aria-labelledby="about-version">
            <h2 id="about-version" className="text-heading-md">{t("about.build.version")}</h2>
            {about.isPending ? <DataState kind="loading" /> : about.isError ? (
              <DataState kind="error" message={t("about.build.unavailable")} onRetry={() => void about.refetch()} />
            ) : (
              <dl className="mt-2">
                <div className={row}>
                  <dt className={label}>{t("about.build.package")}</dt>
                  <dd className={value}>{t("about.build.packageVersion", {
                    packageName: "swb-one", version: about.data.version === "unknown" ? unknown : about.data.version,
                  })}</dd>
                </div>
                <div className={row}>
                  <dt className={label}>{t("about.build.commit")}</dt>
                  <dd className="col-span-2 flex min-w-0 items-center justify-between gap-2">
                    {hasCommit ? (
                      <>
                        <a className={`${value} hover:underline`} href={`${repository}/commit/${commit}`} target="_blank" rel="noreferrer" title={commit}>{commit.slice(0, 7)}</a>
                        <CopyButton text={commit} label={t("about.build.copyCommit")} />
                      </>
                    ) : <span className={value}>{about.data.commit === "unknown" ? unknown : about.data.commit}</span>}
                  </dd>
                </div>
                <div className={row}>
                  <dt className={label}>{t("about.build.built")}</dt>
                  <dd className={value}>{buildDate(about.data.build_date)}</dd>
                </div>
                {session?.signed_in && <UpdateRow csrf={session.csrf} version={about.data.version} />}
              </dl>
            )}
          </section>

          {about.data && (
            <section aria-labelledby="about-blocks">
              <h2 id="about-blocks" className="text-heading-md">{t("about.blocks.heading")}</h2>
              {about.data.blocks.length ? (
                <dl className="mt-2">
                  {about.data.blocks.map(block => (
                    <div key={block.name} className={row}>
                      <dt className={label}>{block.name}</dt>
                      <dd className={value}>{block.version}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="mt-2 text-muted-foreground">{t("about.blocks.enabled.other", { count: 0 })}</p>}
            </section>
          )}
        </div>

        <div className="min-w-0">
          <section aria-labelledby="about-open-source">
            <h2 id="about-open-source" className="text-heading-md">{t("about.links.openSource")}</h2>
            <ul className="mt-2"><ExternalLinks links={openSourceLinks} /></ul>
          </section>

          <section aria-labelledby="about-links" className="mt-6 md:mt-8">
            <h2 id="about-links" className="text-heading-md">{t("about.links.heading")}</h2>
            <ul className="mt-2">
              <ExternalLinks links={projectLinks} />
              <li>
                <Link className={link} to="/audit">
                  <span className={`${label} col-span-2 group-hover:underline`}>{t("about.links.audit")}</span>
                  <ChevronRight aria-hidden className="size-3.5" />
                </Link>
              </li>
              {reportIssue && (
                <li>
                  <button type="button" className={`${link} w-full text-left`} onClick={() => reportIssue()}>
                    <span className={`${label} col-span-2 group-hover:underline`}>{t("issueReport.action")}</span>
                    <ChevronRight aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
