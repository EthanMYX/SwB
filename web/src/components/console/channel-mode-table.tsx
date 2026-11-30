import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ChannelModeRow, ModeMenu, TargetMenu, modeOptions } from "@/components/console/channel-mode-row"
import { Button } from "@/components/ui/button"
import { ApiError, sessionQuery } from "@/lib/api"
import { channelModesQuery, modeKey, modeTargetsQuery, saveChannelMode, type ModeChanges, type ModeRow, type ModesStatus } from "@/lib/channel-modes"
import { useFormat, useT } from "../../i18n"
import type { MessageKey } from "../../i18n/runtime"

type Draft = Partial<ModeChanges>

function saveError(error: unknown): MessageKey {
  if (error instanceof ApiError) {
    if (error.code === "csrf") return "channelModes.refreshError"
    if (error.code === "mode_not_saved") return "channelModes.modeNotSaved"
  }
  return "channelModes.saveError"
}

export function ChannelModeTable({ label, rows, status }: { label: string; rows: ModeRow[]; status: ModesStatus }) {
  const t = useT()
  const format = useFormat()
  const [selection, setSelection] = useState<string[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [errors, setErrors] = useState<Record<string, MessageKey>>({})
  const [saving, setSaving] = useState(false)
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const targets = useQuery({ ...modeTargetsQuery, enabled: rows.length > 0 })
  const targetList = targets.data ?? []
  const selected = rows.filter(row => selection.includes(modeKey(row)))
  const changed = rows.filter(row => drafts[modeKey(row)])
  const selectionOptions = status.schema.modes.filter(mode => selected.every(row => modeOptions(row, status).includes(mode)))
  const disabled = !session?.csrf || saving
  const allSelected = selected.length === rows.length
  if (rows.length === 0) return null

  function stage(entries: ModeRow[], patch: Draft) {
    const keys = entries.map(modeKey)
    setErrors(old => Object.fromEntries(Object.entries(old).filter(([key]) => !keys.includes(key))))
    setDrafts(old => {
      const next = { ...old }
      for (const row of entries) {
        const key = modeKey(row)
        if (patch.mode === "inherit") {
          if (row.override_channel != null) next[key] = { mode: "inherit" }
          else delete next[key]
          continue
        }
        const draft = { ...next[key], ...patch }
        if (draft.mode === row.mode) delete draft.mode
        if (draft.target === row.target) delete draft.target
        const triage = row.triage_actions ?? row.actions
        if (draft.actions && draft.actions.length === triage.length
          && draft.actions.every(action => triage.includes(action))) delete draft.actions
        if (Object.keys(draft).length > 0) next[key] = draft
        else delete next[key]
      }
      return next
    })
  }

  async function save() {
    setSaving(true)
    try {
      const results = await Promise.allSettled(changed.map(row => {
        const draft = drafts[modeKey(row)]
        return saveChannelMode(row, { ...draft, mode: draft.mode ?? row.mode }, session?.csrf ?? null)
      }))
      const failed = Object.fromEntries(results.flatMap((result, i) =>
        result.status === "rejected" ? [[modeKey(changed[i]), saveError(result.reason)]] : []))
      client.setQueryData(channelModesQuery.queryKey, old => old && ({
        ...old, spaces: old.spaces.map(row => {
          const result = results[changed.findIndex(entry => modeKey(entry) === modeKey(row))]
          return result?.status === "fulfilled" && modeKey(result.value) === modeKey(row) ? result.value : row
        }),
      }))
      await client.invalidateQueries({ queryKey: channelModesQuery.queryKey })
      setErrors(failed)
      setDrafts(old => Object.fromEntries(Object.entries(old).filter(([key]) => Object.hasOwn(failed, key))))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-2">
      {(selected.length > 0 || changed.length > 0) && (
        <div role="group" aria-label={t("channelModes.editing")}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-y py-2 text-body-sm">
          <div className="flex flex-wrap items-center gap-2">
            {selected.length > 0 && (
              <>
                <span className="text-muted-foreground" aria-live="polite">
                  {t("channelModes.selected", { count: format.number(selected.length, { useGrouping: false }) })}
                </span>
                <ModeMenu label={t("channelModes.modeForSelected")} options={selectionOptions}
                  reset={selected.some(row => row.override_channel != null || drafts[modeKey(row)])}
                  disabled={disabled} onChange={mode => stage(selected, { mode })} />
                <TargetMenu label={t("channelModes.targetForSelected")} targets={targetList} unavailable={targets.isError}
                  busy={targets.isPending} bulk disabled={disabled || selected.every(row => drafts[modeKey(row)]?.mode === "inherit")}
                  onChange={target => stage(selected.filter(row => drafts[modeKey(row)]?.mode !== "inherit"), { target })} />
                <Button variant="ghost" size="sm" disabled={saving} onClick={() => setSelection([])}>{t("channelModes.clearSelection")}</Button>
              </>
            )}
          </div>
          {changed.length > 0 && (
            <div className="ms-auto flex items-center gap-2">
              <span className="text-muted-foreground" aria-live="polite">
                {t.plural("channelModes.changes", changed.length, { count: format.number(changed.length, { useGrouping: false }) })}
              </span>
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => { setDrafts({}); setErrors({}) }}>{t("console.cancel")}</Button>
              <Button size="sm" disabled={disabled} onClick={() => void save()}>{t(saving ? "console.saving" : "console.save")}</Button>
            </div>
          )}
        </div>
      )}
      <table aria-label={label} className="w-full table-fixed border-collapse text-left text-body-sm max-md:block">
        <thead>
          <tr className="border-b text-caption text-muted-foreground max-md:block max-md:py-2">
            <th scope="col" className="w-8 py-2 font-normal">
              <input type="checkbox" aria-label={t("channelModes.selectAllChannels")} checked={allSelected}
                ref={element => { if (element) element.indeterminate = selected.length > 0 && !allSelected }}
                onChange={() => setSelection(allSelected ? [] : rows.map(modeKey))} disabled={disabled}
                className="size-4 align-middle accent-primary" />
              <span className="ms-2 md:sr-only">{t("channelModes.selectAll")}</span>
            </th>
            <th scope="col" className="py-2 font-normal max-md:hidden">{t("console.channel")}</th>
            <th scope="col" className="w-23/100 py-2 font-normal max-md:hidden">{t("console.mode")}</th>
            <th scope="col" className="w-1/4 py-2 font-normal max-md:hidden">{t("console.target")}</th>
            <th scope="col" className="w-24 py-2 text-right font-normal max-md:hidden"><span className="sr-only">{t("channelModes.details")}</span></th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {rows.map(row => {
            const key = modeKey(row)
            return <ChannelModeRow key={key} row={row} status={status} targets={targetList}
              targetsBusy={targets.isPending} targetsUnavailable={targets.isError} draft={drafts[key]} error={errors[key]}
              selected={selection.includes(key)} busy={disabled}
              onSelect={() => setSelection(old => old.includes(key) ? old.filter(value => value !== key) : [...old, key])}
              onChange={patch => stage([row], patch)} />
          })}
        </tbody>
      </table>
    </div>
  )
}
