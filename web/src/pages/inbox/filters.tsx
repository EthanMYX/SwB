import { useT } from "../../i18n"
import type { MessageKey } from "../../i18n/runtime"
import { useState, type FormEvent } from "react"
import { Search, SlidersHorizontal } from "lucide-react"
import { Popover } from "radix-ui"
import { useSearchParams } from "react-router-dom"
import { Button } from "@/components/ui/button"

const textFilters = [["sender", "inbox.filter.sender"], ["recipient", "inbox.filter.recipient"], ["block", "inbox.filter.block"], ["channel", "inbox.filter.channel"], ["project", "inbox.filter.project"]] as const
const valueFilters: readonly [string, MessageKey, Readonly<Record<string, MessageKey | { platform: string }>>][] = [
  ["kind", "inbox.filter.kind", {
    message: "inbox.filter.message", reply: "inbox.filter.reply", final: "inbox.filter.result", watch_digest: "inbox.filter.watchDigest", triage_note: "inbox.filter.triageNote",
    slack_event: { platform: "Slack" }, telegram_event: { platform: "Telegram" },
    discord_event: { platform: "Discord" }, wechat_event: { platform: "WeChat" },
    context: "inbox.filter.context", conversation: "inbox.filter.conversation",
  }],
  ["status", "inbox.filter.status", {
    sent: "inbox.filter.sent", delivered: "inbox.filter.delivered", answered: "inbox.filter.answered", completed: "inbox.filter.completed", cancelled: "inbox.filter.cancelled",
  }],
  ["unread", "inbox.filter.readState", { 1: "inbox.filter.unread", 0: "inbox.filter.read" }],
]
const fields = [...textFilters, ...valueFilters].map(([key]) => key)
const queryFields = ["q", "sort", ...fields]
const control = "min-h-9 min-w-0 rounded-md border border-border-strong bg-surface px-2.5 text-body-sm"

export function inboxQuery(params: URLSearchParams) {
  const query = new URLSearchParams()
  for (const key of queryFields) {
    const value = params.get(key)
    if (value) query.set(key, value)
  }
  return query
}

export function InboxFilters() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(false)
  const active = fields.some((key) => params.has(key))
  const search = params.get("q") || ""

  function update(values: FormData | URLSearchParams, keys: readonly string[]) {
    const next = new URLSearchParams(params)
    for (const key of keys) {
      const value = values.get(key)?.toString().trim()
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (next.toString() !== params.toString()) setParams(next)
  }

  function submit(event: FormEvent<HTMLFormElement>, keys: readonly string[]) {
    event.preventDefault()
    update(new FormData(event.currentTarget), keys)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form className="flex min-w-40 flex-1 items-center gap-1" onSubmit={(event) => submit(event, ["q"])}>
        <input type="search" name="q" aria-label={t("inbox.filter.searchInbox")} placeholder={t("inbox.filter.searchInbox")} className={`${control} w-full`}
          key={search} defaultValue={search} maxLength={500} />
        <Button type="submit" variant="ghost" size="icon" aria-label={t("inbox.filter.search")}><Search aria-hidden /></Button>
      </form>
      <select aria-label={t("inbox.filter.sort")} className={control} value={params.get("sort") === "oldest" ? "oldest" : ""}
        onChange={(event) => update(new URLSearchParams({ sort: event.currentTarget.value }), ["sort"])}>
        <option value="">{t("inbox.filter.newestFirst")}</option>
        <option value="oldest">{t("inbox.filter.oldestFirst")}</option>
      </select>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button variant={active ? "secondary" : "outline"} size="sm" className="min-h-9">
            <SlidersHorizontal aria-hidden />{" "}{t("inbox.filter.filters")}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={6} aria-label={t("inbox.filter.ariaLabel")}
            className="z-50 max-h-inbox-filters w-inbox-filters overflow-y-auto rounded-md border border-border-strong bg-surface p-3 shadow-md">
            <form key={params.toString()} className="grid grid-cols-2 gap-2" onSubmit={(event) => {
              submit(event, fields)
              setOpen(false)
            }}>
              {textFilters.map(([key, label]) => (
                <label key={key} className="grid min-w-0 gap-1 text-label-sm">
                  {t(label)}
                  <input name={key} className={control} defaultValue={params.get(key) || ""} maxLength={key === "project" ? 48 : 200} />
                </label>
              ))}
              {valueFilters.map(([key, label, choices]) => (
                <label key={key} className="grid min-w-0 gap-1 text-label-sm">
                  {t(label)}
                  <select name={key} className={control} defaultValue={params.get(key) || ""}>
                    <option value="">{t("inbox.filter.any")}</option>
                    {Object.entries(choices).map(([value, choice]) => (
                      <option key={value} value={value}>
                        {typeof choice === "string" ? t(choice) : t("inbox.filter.platformEvent", choice)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="col-span-2 mt-1 flex justify-end gap-2">
                <Popover.Close asChild>
                  <Button variant="ghost" onClick={() => update(new URLSearchParams(), fields)}>{t("inbox.filter.clear")}</Button>
                </Popover.Close>
                <Button type="submit">{t("inbox.filter.apply")}</Button>
              </div>
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
