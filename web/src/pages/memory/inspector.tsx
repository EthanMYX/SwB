import { useFormat, useT } from "../../i18n"
import type { MessageKey, Translate } from "../../i18n/runtime"
import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import { Dialog } from "radix-ui"
import { toast } from "sonner"
import { DataState } from "@/components/data-state"
import { Disclosure } from "@/components/disclosure"
import { Field, Input } from "@/components/field"
import { Button } from "@/components/ui/button"
import { sessionQuery } from "@/lib/api"
import { applyMemoryAction, fetchMemoryDetail, fetchMoveScopes, type MemoryAction, type MemoryNote } from "./api"
import { Time } from "@/components/time"
import { Author, useScopeName } from "./display"

const confirmationLabels = {
  move: "memory.note.confirmMove",
  rename: "memory.note.confirmRename",
  promote: "memory.note.confirmPromote",
  delete: "memory.note.confirmDelete",
} as const

const revisionActions: Readonly<Partial<Record<string, MessageKey>>> = {
  append: "memory.revision.append",
  create: "memory.revision.create",
  delete: "memory.revision.delete",
  edit: "memory.revision.edit",
  insert: "memory.revision.insert",
  rename: "memory.revision.rename",
  replace: "memory.revision.replace",
  sync: "memory.revision.sync",
}

function revisionLabel(action: string, t: Translate) {
  const key = Object.hasOwn(revisionActions, action) ? revisionActions[action] : undefined
  if (key) return t(key)
  const move = /^move (\S+) -> (\S+)$/.exec(action)
  if (move) return t("memory.revision.move", { from: move[1], arrow: "->", to: move[2] })
  const restore = /^restore (\d+)$/.exec(action)
  return restore ? t("memory.revision.restore", { revision: restore[1] }) : action
}

export function NoteInspector({ note, onClose, onRelocate }: {
  note: MemoryNote
  onClose: () => void
  onRelocate: (scope: string) => void
}) {
  const t = useT()
  const format = useFormat()
  const scopeName = useScopeName()
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const csrf = session?.signed_in ? session.csrf : null
  const [action, setAction] = useState<MemoryAction["kind"] | null>(null)
  const [toScope, setToScope] = useState("")
  const [draft, setDraft] = useState({ title: "", body: "", tags: "" })
  const [path, setPath] = useState("")
  const [restoreRev, setRestoreRev] = useState<number | null>(null)
  const actionButtons = useRef<HTMLDivElement>(null)
  const confirmation = useRef<HTMLFormElement>(null)
  const trigger = useRef<{ button: HTMLButtonElement; kind: MemoryAction["kind"] }>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const pathInput = useRef<HTMLInputElement>(null)
  const detail = useQuery({
    queryKey: ["memory", "detail", note.id],
    queryFn: ({ signal }) => fetchMemoryDetail(note.id, signal),
  })
  const projects = useQuery({
    queryKey: ["memory", "destinations"],
    queryFn: ({ signal }) => fetchMoveScopes(signal),
    enabled: action === "move" && !!csrf,
  })
  const mutation = useMutation({
    mutationFn: (next: MemoryAction) => {
      if (!csrf) throw new Error("A CSRF token is required")
      return applyMemoryAction(note.id, next, csrf)
    },
    retry: false,
    onSuccess: async (_, saved) => {
      void client.invalidateQueries({ queryKey: ["memory", "scopes"] })
      void client.invalidateQueries({ queryKey: ["memory", "notes"] })
      if (saved.kind === "delete") {
        client.removeQueries({ queryKey: ["memory", "detail", note.id], exact: true })
        onClose()
        toast.success(t("memory.note.deleted"))
      } else {
        if (saved.kind === "move" || saved.kind === "promote") {
          onRelocate(saved.kind === "move" ? saved.toScope : "general")
        }
        await client.invalidateQueries({ queryKey: ["memory", "detail", note.id], exact: true })
        setAction(null)
        setToScope("")
        setRestoreRev(null)
        toast.success({
          edit: t("memory.note.saved"),
          rename: t("memory.note.pathSaved"),
          restore: t("memory.note.revisionRestored"),
          promote: t("memory.note.promoted", { scope: scopeName("general") }),
          move: t("memory.note.moved"),
        }[saved.kind])
      }
    },
  })
  const entry = detail.data
  const scope = entry?.scope ?? note.scope
  const destinations = projects.data?.filter((destination) => destination !== scope) ?? []
  const validDestination = destinations.includes(toScope)
  const scopePath = scope === "general" ? "general" : scope.replace(/^project:/, "projects/").replace(/^agent:/, "agents/")
  const validPath = path.trim().startsWith(`/memories/${scopePath}/`) && path.trim() !== entry?.path

  useEffect(() => {
    if (action === "edit") titleInput.current?.focus()
    else if (action === "rename") pathInput.current?.focus()
    else if (action) confirmation.current?.focus()
    else if (trigger.current) {
      const { button, kind } = trigger.current
      if (button.isConnected) button.focus()
      else (actionButtons.current?.querySelector<HTMLButtonElement>(`[data-action="${kind}"]`)
        ?? actionButtons.current?.querySelector<HTMLButtonElement>("button"))?.focus()
      trigger.current = null
    }
  }, [action])

  function startAction(next: MemoryAction["kind"] | null, button?: HTMLButtonElement) {
    if (next && button) trigger.current = { button, kind: next }
    mutation.reset()
    setAction(next)
    setToScope("")
    if (next !== "restore") setRestoreRev(null)
    if (next === "edit" && entry) setDraft({ title: entry.title, body: entry.body, tags: entry.tags.join(", ") })
    if (next === "rename" && entry) setPath(entry.path)
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay/50" />
        <Dialog.Content aria-describedby={undefined} onCloseAutoFocus={(event) => event.preventDefault()}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-inset-dialog w-inset-dialog max-w-lg -translate-1/2 flex-col rounded-lg border bg-card text-card-foreground shadow-lg">
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <Dialog.Title className="text-heading-md wrap-anywhere">{entry?.title ?? note.title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t("memory.note.close")} disabled={mutation.isPending}>
                <X aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4">
            {detail.isPending ? <DataState kind="loading" message={t("memory.note.loading")} />
              : detail.isError ? (
                <DataState kind="error" message={t("memory.note.unavailable")} onRetry={() => void detail.refetch()} />
              ) : entry && (
                <>
                  <dl className="grid grid-cols-auto-fill items-baseline gap-x-3 gap-y-2 border-b pb-4 text-label-sm">
                    {entry.key && <>
                      <dt className="text-muted-foreground">{t("memory.key")}</dt>
                      <dd className="font-mono break-all">{entry.key}</dd>
                    </>}
                    <dt className="text-muted-foreground">{t("memory.note.path")}</dt>
                    <dd className="font-mono wrap-anywhere">{entry.path}</dd>
                    <dt className="text-muted-foreground">{t("memory.note.scope")}</dt>
                    <dd className="font-mono break-all">{scopeName(scope)}</dd>
                    <dt className="text-muted-foreground">{t("memory.note.namespace")}</dt>
                    <dd className="font-mono break-all">{entry.namespace}</dd>
                    <dt className="text-muted-foreground">{t("memory.note.createdBy")}</dt>
                    <dd><Author source={entry.created_by} /></dd>
                    <dt className="text-muted-foreground">{t("memory.note.changedBy")}</dt>
                    <dd><Author source={entry.content_by} /></dd>
                    {entry.sync_source && <>
                      <dt className="text-muted-foreground">{t("memory.note.syncedFrom")}</dt>
                      <dd className="wrap-anywhere">{entry.sync_source}</dd>
                    </>}
                    <dt className="text-muted-foreground">{t("memory.updated")}</dt>
                    <dd><Time value={entry.updated_at} /></dd>
                    {!!entry.tags.length && <>
                      <dt className="text-muted-foreground">{t("memory.note.tags")}</dt>
                      <dd className="break-words">{format.list(entry.tags, { type: "unit", style: "short" })}</dd>
                    </>}
                  </dl>
                  {action === "edit" ? (
                    <form className="space-y-3 pt-4" aria-label={t("memory.note.editNote")} onSubmit={(event) => {
                      event.preventDefault()
                      if (draft.title.trim() && !mutation.isPending) {
                        mutation.mutate({ kind: "edit", ...draft, tags: draft.tags.split(",").map(tag => tag.trim()).filter(Boolean) })
                      }
                    }}>
                      <Field label={t("memory.note.title")}>
                        <Input ref={titleInput} required maxLength={200} value={draft.title} disabled={mutation.isPending}
                          onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
                      </Field>
                      <Field label={t("memory.note.tags")}>
                        <Input value={draft.tags} disabled={mutation.isPending}
                          onChange={event => setDraft({ ...draft, tags: event.target.value })} />
                      </Field>
                      <Field label={t("memory.note.body")}>
                        <textarea className="min-h-32 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-body-md"
                          maxLength={20_000} value={draft.body} disabled={mutation.isPending}
                          onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
                      </Field>
                      {mutation.isError && <p role="alert" className="text-body-sm text-destructive">{t("memory.note.saveFailed")}</p>}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" type="submit" disabled={!draft.title.trim() || mutation.isPending}>
                          {mutation.isPending ? t("memory.saving") : t("memory.save")}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => startAction(null)}>{t("memory.cancel")}</Button>
                      </div>
                    </form>
                  ) : entry.body && <div className="py-4 text-body-sm leading-6 whitespace-pre-wrap wrap-anywhere">
                    {entry.body}
                  </div>}
                  {action !== "edit" && !!entry.history.length && (
                    <Disclosure summary={t("memory.note.history")} className="border-t py-3" summaryProps={{ onClick: (event) => {
                        if (action === "restore") {
                          event.preventDefault()
                          if (!mutation.isPending) startAction(null)
                        }
                      } }}>
                      <ul className="mt-2 divide-y text-label-sm">
                        {entry.history.map((revision) => (
                          <li key={revision.rev} className="py-2">
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <p className="capitalize wrap-anywhere">{revisionLabel(revision.action, t)}</p>
                                <div className="flex flex-wrap gap-x-2 text-muted-foreground">
                                  <Author source={revision.source} compact />
                                  <Time value={revision.at} />
                                </div>
                              </div>
                              {csrf && <Button size="sm" variant="outline" disabled={!!action} onClick={(event) => {
                                startAction("restore", event.currentTarget)
                                setRestoreRev(revision.rev)
                              }}>{t("memory.restore")}</Button>}
                            </div>
                            {action === "restore" && restoreRev === revision.rev && (
                              <form ref={confirmation} tabIndex={-1} aria-label={t("memory.note.confirmRestore")} className="mt-3 space-y-2"
                                onSubmit={(event) => {
                                  event.preventDefault()
                                  if (!mutation.isPending) mutation.mutate({ kind: "restore", rev: revision.rev })
                                }}>
                                <p className="text-body-sm">{t("memory.note.restoreRevisionQuestion")}</p>
                                {mutation.isError && <p role="alert" className="text-body-sm text-destructive">{t("memory.note.restoreFailed")}</p>}
                                <div className="flex flex-wrap gap-2">
                                  <Button type="submit" size="sm" disabled={mutation.isPending}>
                                    {mutation.isPending ? t("memory.restoring") : t("memory.note.restoreRevision")}
                                  </Button>
                                  <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => startAction(null)}>{t("memory.cancel")}</Button>
                                </div>
                              </form>
                            )}
                          </li>
                        ))}
                      </ul>
                    </Disclosure>
                  )}
                  {csrf && action !== "edit" && action !== "restore" && (
                    <section aria-label={t("memory.note.actions")} className="border-t pt-4">
                      {!action ? (
                        <div ref={actionButtons} className="flex flex-wrap items-center gap-2">
                          <Button size="sm" variant="outline" data-action="edit" onClick={(event) => startAction("edit", event.currentTarget)}>{t("memory.note.edit")}</Button>
                          <Button size="sm" variant="outline" data-action="rename" onClick={event => startAction("rename", event.currentTarget)}>{t("memory.note.renamePath")}</Button>
                          {scope !== "general" && <Button size="sm" variant="outline" data-action="promote" onClick={(event) => startAction("promote", event.currentTarget)}>{t("memory.note.promote")}</Button>}
                          <Button size="sm" variant="outline" data-action="move" onClick={(event) => startAction("move", event.currentTarget)}>{t("memory.note.move")}</Button>
                          <Button size="sm" variant="ghost" data-action="delete" className="text-destructive" onClick={(event) => startAction("delete", event.currentTarget)}>{t("memory.note.delete")}</Button>
                        </div>
                      ) : (
                        <form ref={confirmation} tabIndex={-1} aria-label={t(confirmationLabels[action])} className="space-y-3" onSubmit={(event) => {
                          event.preventDefault()
                          if (mutation.isPending) return
                          if (action === "move") {
                            if (validDestination) mutation.mutate({ kind: "move", toScope })
                          } else if (action === "rename") {
                            if (validPath) mutation.mutate({ kind: "rename", path: path.trim() })
                          } else mutation.mutate({ kind: action })
                        }}>
                          {action === "move" ? (
                            projects.isPending ? <DataState kind="loading" message={t("memory.note.loadingProjects")} className="py-0" />
                              : projects.isError ? (
                                <DataState kind="error" message={t("memory.note.projectsUnavailable")} onRetry={() => void projects.refetch()} className="py-0" />
                              ) : destinations.length ? (
                                <Field label={t("memory.note.moveToProject")}>
                                  <select
                                    value={toScope}
                                    disabled={mutation.isPending}
                                    onChange={(event) => { setToScope(event.target.value); mutation.reset() }}
                                    className="block min-h-9 w-full rounded-md border border-border-strong bg-surface px-2 text-body-md"
                                  >
                                    <option value="">{t("memory.note.selectProject")}</option>
                                    {destinations.map((destination) => <option value={destination} key={destination}>{scopeName(destination)}</option>)}
                                  </select>
                                </Field>
                              ) : <DataState kind="empty" message={t.plural("memory.note.otherProjectCount", 0)} className="py-0" />
                          ) : null}
                          {action === "rename" && (
                            <Field label={t("memory.note.path")}>
                              <Input ref={pathInput} required maxLength={250} value={path} disabled={mutation.isPending}
                                onChange={event => { setPath(event.target.value); mutation.reset() }} />
                            </Field>
                          )}
                          {mutation.isError && (
                            <p role="alert" className="text-body-sm text-destructive">
                              {action === "rename" ? t("memory.note.checkPath")
                                : action === "delete" ? t("memory.note.deleteFailed") : action === "promote" ? t("memory.note.promoteFailed") : t("memory.note.moveFailed")}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="submit"
                              size="sm"
                              variant={action === "delete" ? "destructive" : "default"}
                              disabled={mutation.isPending || (action === "move" && !validDestination)
                                || (action === "rename" && !validPath)}
                            >
                              {mutation.isPending ? t("memory.saving") : action === "rename" ? t("memory.save")
                                : action === "delete" ? t("memory.note.deleteNote") : action === "promote" ? t("memory.note.promoteToScope", { scope: scopeName("general") }) : t("memory.note.moveNote")}
                            </Button>
                            <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => startAction(null)}>{t("memory.cancel")}</Button>
                          </div>
                        </form>
                      )}
                    </section>
                  )}
                </>
              )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
