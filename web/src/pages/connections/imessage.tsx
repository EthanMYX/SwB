import { useId, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChatRouting } from "@/components/console/chat-routing"
import { ConnectionStatus } from "@/components/console/connection-status"
import { Field } from "@/components/field"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import { ApiError, sessionQuery, SignedOutError } from "@/lib/api"
import { setupGuide } from "@/lib/console-docs"
import { connectorBrands } from "@/lib/connector-kind"
import { connectionQuery, writeIMessageHandles } from "@/lib/connections"
import { useLocale, useT } from "../../i18n"

const query = connectionQuery("imessage")
const detailRow = "grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5"
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

function OwnerHandles({ handles }: { handles: string[] }) {
  const t = useT()
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const csrf = session?.csrf ?? null
  const errorId = useId()
  const [draft, setDraft] = useState<string>()
  const saved = handles.join("\n")
  const input = draft ?? saved
  const values = input.split(/[\n,]/).map(value => value.trim()).filter(Boolean)
  const changed = values.join("\n") !== saved
  const save = useMutation({
    mutationFn: (values: string[]) => writeIMessageHandles(values, csrf),
    onMutate: () => client.cancelQueries({ queryKey: query.queryKey }),
    onSuccess: ({ handles }) => {
      client.setQueryData(query.queryKey, current => current?.details
        ? { ...current, details: { ...current.details, handles } } : current)
      setDraft(undefined)
      return client.invalidateQueries({ queryKey: query.queryKey })
    },
  })
  const failure = save.error && !(save.error instanceof SignedOutError)
  const invalid = save.error instanceof ApiError && save.error.status === 400
  const disabled = !csrf || save.isPending

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!disabled && changed) save.mutate(values)
  }

  return (
    <form className="max-w-120 space-y-2" method="post" onSubmit={submit}>
      <Field label={t("connections.imessage.ownerHandles")}>
        <textarea rows={3} autoComplete="off" autoCapitalize="none" spellCheck={false} value={input} disabled={disabled}
          placeholder={t("connections.imessage.handlePlaceholder")} aria-invalid={invalid || undefined} aria-describedby={failure ? errorId : undefined}
          className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 font-mono text-mono-sm placeholder:text-muted-foreground"
          onChange={event => {
            setDraft(event.currentTarget.value)
            if (save.isError) save.reset()
          }} />
      </Field>
      <Button type="submit" disabled={disabled || !changed}>
        {t(save.isPending ? "console.saving" : "console.save")}
      </Button>
      {failure && <p id={errorId} role="alert" className="text-destructive">{t(invalid ? "connections.imessage.checkHandles" : "connections.imessage.saveFailed")}</p>}
    </form>
  )
}

export function IMessageConnection() {
  const t = useT()
  const { locale } = useLocale()
  const result = useQuery({ ...query, refetchInterval: 15_000 })
  const details = result.data?.details
  const lastMessage = details?.last_message_at == null ? null : new Date(details.last_message_at * 1_000)

  return (
    <>
      <header className="flex items-center gap-3">
        <LogoTile kind="imessage" className="size-10" />
        <div role={result.isError ? "alert" : "status"}>
          <ConnectionStatus state={result.isError ? "unavailable" : result.data?.state ?? "loading"}
            label={result.isError ? t("connections.imessage.statusUnavailable") : undefined} />
        </div>
        {result.isError && <Button variant="outline" onClick={() => void result.refetch()}>{t("common.retry")}</Button>}
        {result.data?.state === "not_configured" && <Button asChild><a href={setupGuide("imessage", { locale })}>{t("connections.imessage.setUp", { imessage: connectorBrands.imessage })}</a></Button>}
      </header>
      {details && (
        <>
          {(details.companion_name || lastMessage) && (
            <dl className="max-w-120">
              {details.companion_name && (
                <div className={detailRow}>
                  <dt className="text-muted-foreground">{t("connections.imessage.mac")}</dt>
                  <dd className="wrap-anywhere">{details.companion_name}</dd>
                </div>
              )}
              {lastMessage && (
                <div className={detailRow}>
                  <dt className="text-muted-foreground">{t("connections.imessage.lastMessage")}</dt>
                  <dd><time dateTime={lastMessage.toISOString()}>{dateFormat.format(lastMessage)}</time></dd>
                </div>
              )}
            </dl>
          )}
          <OwnerHandles key={result.data?.block} handles={details.handles} />
          {result.data?.block && <ChatRouting key={result.data.block} block={result.data.block} />}
        </>
      )}
    </>
  )
}
