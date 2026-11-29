import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronRight, ExternalLink } from "lucide-react"
import { Link } from "react-router-dom"
import { PRODUCT_NAME, TAGLINE } from "@/app/brand"
import { CopyButton } from "@/components/copy-button"
import { DataState } from "@/components/data-state"
import { SwbIcon } from "@/components/swb-icon"
import { Button } from "@/components/ui/button"
import { appGroupMessages } from "@/i18n/app-groups"
import { isObject, requestJson, sessionQuery, SignedOutError } from "@/lib/api"
import { requestUpdate, updateQuery } from "@/lib/console-update"

const repository = "https://github.com/ZhehanZhang/SwB"
const mainFiles = `${repository}/blob/main`
const openSourceLinks = [
  ["License", "Apache-2.0", `${mainFiles}/LICENSE`],
  ["Repository", "github.com/ZhehanZhang/SwB", repository],
  ["Contributing", "", `${mainFiles}/CONTRIBUTING.md`],
  ["Code of Conduct", "", `${mainFiles}/CODE_OF_CONDUCT.md`],
  ["Website", "swb.one", "https://swb.one"],
] as const
const projectLinks = [
  ["Docs", "README.md", `${mainFiles}/README.md`],
  ["Security policy", "", `${mainFiles}/SECURITY.md`],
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
const updateErrors = new Map([
  ["check_failed", "Update check failed"],
  ["verification_failed", "Update verification failed"],
  ["rolled_back", "Update rolled back"],
  ["apply_failed", "Update failed"],
  ["apply_stalled", "Update stalled"],
])

function UpdateRow({ csrf, version }: { csrf: string | null; version: string }) {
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

  const error = apply.isError && !(apply.error instanceof SignedOutError) ? "Update request failed"
    : status?.reason && updateErrors.get(status.reason)
  const upToDate = apply.isSuccess && status && !status.available && !status.started && status.reason === null
  return (
    <div className={row}>
      <dt className={label}>Update</dt>
      <dd className="col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {update.isPending ? <span role="status">Loading…</span> : !status ? (
          <>
            <span role="alert">Update status unavailable</span>
            <Button variant="outline" size="sm" onClick={() => void update.refetch()}>Retry</Button>
          </>
        ) : (
          <>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {status.available && <span className={value}>{status.available}</span>}
              {error ? <span role="alert">{error}</span> : upToDate && <span role="status">Up to date</span>}
              {status.available && !status.can_apply && !status.started && status.action && (
                <span className={value}>{status.action}</span>
              )}
            </span>
            {status.started ? <span role="status">{status.reason === "idle" ? "Update queued" : "Updating"}</span>
              : !status.available || status.can_apply ? (
                <Button variant="outline" size="sm" disabled={!csrf || apply.isPending}
                  onClick={() => { if (csrf) apply.mutate(csrf) }}>
                  {apply.isPending ? "Checking…" : status.available ? "Update" : "Check and update"}
                </Button>
              ) : (
                <a className="shrink-0 hover:underline" href={updateHelp.test(status.help_url) ? status.help_url
                  : "https://swb.one/docs/operate#backups-and-upgrades"} target="_blank" rel="noreferrer">Update guide</a>
              )}
          </>
        )}
      </dd>
    </div>
  )
}

function ExternalLinks({ links }: { links: readonly (readonly [string, string, string])[] }) {
  return links.map(([title, detail, href]) => (
    <li key={title}>
      <a className={link} href={href} target="_blank" rel="noreferrer" aria-label={detail ? `${title} ${detail}` : title}>
        <span className={label}>{title}</span>
        <span className={`${value} pe-2 group-hover:underline`}>{detail}</span>
        <ExternalLink aria-hidden className="size-3.5" />
      </a>
    </li>
  ))
}

function buildDate(value: string) {
  if (!value.includes("T")) return value
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? value : `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`
}

export function AboutPage() {
  const { locale, messages } = appGroupMessages()
  const { data: session } = useQuery(sessionQuery)
  const about = useQuery({
    queryKey: aboutKey,
    queryFn: ({ signal }) => requestJson("/api/about", isAbout, { signal }),
    staleTime: Infinity,
  })
  const commit = about.data?.commit
  const hasCommit = !!commit && /^[a-f0-9]{7,64}$/.test(commit)

  return (
    <div className="w-full max-w-276 space-y-6 text-body-sm md:space-y-8 md:pt-2">
      <header className="flex items-start gap-3 md:gap-4">
        <SwbIcon className="size-10 shrink-0 md:size-12" />
        <div className="space-y-1">
          <p className="font-display text-display-lg">{PRODUCT_NAME}</p>
          <p className="text-foreground">{TAGLINE.en}</p>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-x-16">
        <div className="min-w-0 space-y-6 md:space-y-8">
          <section aria-labelledby="about-version">
            <h2 id="about-version" className="text-heading-md">Version</h2>
            {about.isPending ? <DataState kind="loading" /> : about.isError ? (
              <DataState kind="error" message="Build information unavailable." onRetry={() => void about.refetch()} />
            ) : (
              <dl className="mt-2">
                <div className={row}>
                  <dt className={label}>Package</dt>
                  <dd className={value}>swb-one {about.data.version}</dd>
                </div>
                <div className={row}>
                  <dt className={label}>Commit</dt>
                  <dd className="col-span-2 flex min-w-0 items-center justify-between gap-2">
                    {hasCommit ? (
                      <>
                        <a className={`${value} hover:underline`} href={`${repository}/commit/${commit}`} target="_blank" rel="noreferrer" title={commit}>{commit.slice(0, 7)}</a>
                        <CopyButton text={commit} label="Copy commit" />
                      </>
                    ) : <span className={value}>{about.data.commit}</span>}
                  </dd>
                </div>
                <div className={row}>
                  <dt className={label}>Built</dt>
                  <dd className={value}>{buildDate(about.data.build_date)}</dd>
                </div>
                {session?.signed_in && <UpdateRow csrf={session.csrf} version={about.data.version} />}
              </dl>
            )}
          </section>

          {about.data && (
            <section aria-labelledby="about-blocks">
              <h2 id="about-blocks" className="text-heading-md" lang={locale}>{messages["about.blocks.heading"]}</h2>
              {about.data.blocks.length ? (
                <dl className="mt-2">
                  {about.data.blocks.map(block => (
                    <div key={block.name} className={row}>
                      <dt className={label}>{block.name}</dt>
                      <dd className={value}>{block.version}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="mt-2 text-muted-foreground" lang={locale}>{messages["about.blocks.enabled.other"].replace("{count}", "0")}</p>}
            </section>
          )}
        </div>

        <div className="min-w-0">
          <section aria-labelledby="about-open-source">
            <h2 id="about-open-source" className="text-heading-md">Open source</h2>
            <ul className="mt-2"><ExternalLinks links={openSourceLinks} /></ul>
          </section>

          <section aria-labelledby="about-links" className="mt-6 md:mt-8">
            <h2 id="about-links" className="text-heading-md">Links</h2>
            <ul className="mt-2">
              <ExternalLinks links={projectLinks} />
              <li>
                <Link className={link} to="/audit">
                  <span className={`${label} col-span-2 group-hover:underline`}>Audit</span>
                  <ChevronRight aria-hidden className="size-3.5" />
                </Link>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
