import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ExternalLink, Plus, X } from "lucide-react"
import { Dialog } from "radix-ui"
import { CopyButton } from "@/components/copy-button"
import { DataState } from "@/components/data-state"
import { Field, Input, Textarea } from "@/components/field"
import { LogoTile } from "@/components/logo-tile"
import { Time } from "@/components/time"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n"
import { principalLabel } from "@/lib/agent-identity"
import { requestJson, sessionQuery } from "@/lib/api"
import {
  emptyIssue, isEmptyResponse, isIssueLink, isIssueReport, issueFields, IssueReportContext,
  type IssueDraft, type IssueField, type IssueLink, type IssueTarget, type IssueValues,
} from "@/lib/issue-report"
import type { MessageKey } from "@/i18n/runtime"
import { cn } from "@/lib/utils"

const labels: Record<IssueField, MessageKey> = {
  title: "issueReport.field.title",
  summary: "issueReport.field.summary",
  what_happened: "issueReport.field.whatHappened",
  expected: "issueReport.field.expected",
  steps: "issueReport.field.steps",
  notes: "issueReport.field.notes",
}
const rowClass = cn("console-pressable flex min-h-row min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left text-body-sm data-selected:bg-muted")

function valuesOf(draft: IssueDraft): IssueValues {
  return Object.fromEntries(issueFields.map(field => [field, draft[field]])) as IssueValues
}

function IssueReportDialog({ target, onClose }: { target: IssueTarget; onClose: () => void }) {
  const t = useT()
  const id = useId()
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const csrf = session?.csrf ?? null
  const [selected, setSelected] = useState<string | null>()
  const [values, setValues] = useState<IssueValues>(emptyIssue)
  const [link, setLink] = useState<IssueLink | null>(null)
  const [drafts, setDrafts] = useState<IssueDraft[]>()
  const draft = drafts?.find(item => item.id === selected)
  const notice = draft ? draft.notice : target.notice ?? null
  const report = useQuery({
    queryKey: ["issue-report", notice],
    queryFn: ({ signal }) => requestJson(`/api/issue-report${notice ? `?${new URLSearchParams({ notice })}` : ""}`, isIssueReport, { signal }),
    placeholderData: keepPreviousData,
  })

  const loaded = report.data?.drafts
  useEffect(() => {
    if (!loaded) return
    setDrafts(loaded)
    if (selected !== undefined) return
    const initial = target.draft ? loaded.find(item => item.id === target.draft)
      : target.notice ? loaded.find(item => item.notice === target.notice) : loaded[0]
    setSelected(initial?.id ?? null)
    if (initial) setValues(valuesOf(initial))
  }, [loaded, selected, target.draft, target.notice])

  function choose(next: IssueDraft | null) {
    setSelected(next?.id ?? null)
    setValues(next ? valuesOf(next) : emptyIssue)
    setLink(null)
  }

  const closeDraft = useMutation({
    mutationFn: (draftId: string) => requestJson(`/api/issue-report/drafts/${encodeURIComponent(draftId)}/close`, isEmptyResponse, { method: "POST", csrf }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["issue-report"] }),
  })
  const open = useMutation({
    mutationFn: (_opened: Window | null) => requestJson("/api/issue-report/url", isIssueLink, {
      method: "POST", csrf, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...values, ...(notice && { notice }), ...(draft && { draft_id: draft.id }) }),
    }),
    onSuccess: (result, opened) => {
      if (opened) {
        opened.opener = null
        opened.location.href = result.url
      } else {
        window.open(result.url, "_blank", "noopener,noreferrer")
      }
      setValues(result.fields)
      if (draft) closeDraft.mutate(draft.id)
      if (result.trimmed) setLink(result)
      else onClose()
    },
    onError: (_, opened) => opened?.close(),
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!values.title.trim() || open.isPending) return
    open.mutate(window.open("", "_blank"))
  }

  const diagnostics = link?.diagnostics ?? report.data?.diagnostics.text
  const list = drafts ?? []
  return (
    <Dialog.Root open onOpenChange={next => { if (!next) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay/50" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-inset-dialog w-inset-dialog max-w-xl -translate-1/2 lg:max-w-5xl flex-col rounded-lg border bg-card text-card-foreground shadow-lg">
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <Dialog.Title className="text-heading-md">{t("issueReport.action")}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t("issueReport.close")}><X aria-hidden /></Button>
            </Dialog.Close>
          </div>
          {report.isPending ? <div className="px-4"><DataState kind="loading" /></div>
            : report.isError && !report.data ? (
              <IssueReportContext.Provider value={null}>
                <div className="px-4"><DataState kind="error" message={t("issueReport.unavailable")} onRetry={() => void report.refetch()} /></div>
              </IssueReportContext.Provider>
            ) : (
              <form id={id} onSubmit={submit} className="grid min-h-0 content-start gap-5 overflow-y-auto overscroll-contain px-4 py-4 lg:grid-cols-2 lg:gap-x-6" aria-label={t("issueReport.action")}>
                <div className="min-w-0 space-y-5">
                {list.length > 0 && (
                  <section aria-labelledby={`${id}-drafts`}>
                    <h3 id={`${id}-drafts`} className="text-label-sm text-muted-foreground">{t("issueReport.drafts")}</h3>
                    <ul className="mt-1 space-y-0.5">
                      {list.map(item => (
                        <li key={item.id} className="flex items-center gap-1">
                          <button type="button" className={rowClass} aria-pressed={item.id === selected}
                            data-selected={item.id === selected || undefined} onClick={() => choose(item)}>
                            <span title={principalLabel(item.agent)} className="flex shrink-0"><LogoTile kind={item.agent} className="size-5" /></span>
                            <span className="min-w-0 flex-1 truncate">{item.title}</span>
                            <span className="hidden shrink-0 text-muted-foreground sm:inline">{principalLabel(item.agent)}</span>
                            <Time value={item.created_at * 1_000} className="shrink-0" />
                          </button>
                          <Button variant="ghost" size="icon" className="text-muted-foreground" disabled={!csrf || closeDraft.isPending}
                            aria-label={t("issueReport.dismiss", { title: item.title })} onClick={() => closeDraft.mutate(item.id, {
                              onSuccess: () => { if (item.id === selected) choose(null) },
                            })}>
                            <X aria-hidden />
                          </Button>
                        </li>
                      ))}
                      <li className="flex">
                        <button type="button" className={rowClass} aria-pressed={selected === null}
                          data-selected={selected === null || undefined} onClick={() => choose(null)}>
                          <span className="grid size-5 place-items-center"><Plus aria-hidden className="size-4" /></span>
                          {t("issueReport.newReport")}
                        </button>
                      </li>
                    </ul>
                  </section>
                )}
                <div className="grid gap-3">
                  {issueFields.map(field => (
                    <Field key={field} label={t(labels[field])}>
                      {field === "title" ? (
                        <Input required maxLength={200} value={values.title}
                          onChange={event => setValues({ ...values, title: event.currentTarget.value })} />
                      ) : (
                        <Textarea rows={2} value={values[field]}
                          onChange={event => setValues({ ...values, [field]: event.currentTarget.value })} />
                      )}
                    </Field>
                  ))}
                </div>
                </div>
                <section aria-labelledby={`${id}-diagnostics`} className="flex min-w-0 flex-col">
                  <div className="flex min-h-6 items-center justify-between gap-2">
                    <h3 id={`${id}-diagnostics`} className="text-label-sm">{t("issueReport.diagnostics")}</h3>
                    {link?.trimmed && (
                      <span className="flex items-center gap-1 text-body-sm text-muted-foreground">
                        {t("issueReport.copyDiagnostics")}
                        <CopyButton text={link.diagnostics} label={t("issueReport.copyDiagnostics")} />
                      </span>
                    )}
                  </div>
                  <div className="mt-1 lg:relative lg:flex-1">
                    <pre tabIndex={0} aria-labelledby={`${id}-diagnostics`}
                      className="max-h-48 overflow-auto rounded-lg bg-surface-sunken px-3 py-2 font-mono text-mono-sm whitespace-pre-wrap wrap-anywhere lg:absolute lg:inset-0 lg:max-h-none">
                      {diagnostics}
                    </pre>
                  </div>
                </section>
              </form>
            )}
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t px-4 py-3">
            {open.isError && <p role="alert" className="me-auto text-body-sm text-destructive">{t("issueReport.failed")}</p>}
            <Button type="submit" form={id} disabled={!csrf || !report.data || !values.title.trim() || open.isPending}>
              {t("issueReport.submit")}<ExternalLink aria-hidden />
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function IssueReportProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<IssueTarget | null>(null)
  return (
    <IssueReportContext.Provider value={next => setTarget(next ?? {})}>
      {children}
      {target && <IssueReportDialog key={JSON.stringify(target)} target={target} onClose={() => setTarget(null)} />}
    </IssueReportContext.Provider>
  )
}
