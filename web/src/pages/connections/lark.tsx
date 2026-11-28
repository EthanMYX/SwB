import { useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"
import { siteUrl } from "../../../../site/lib/urls"
import { ChatRouting } from "@/components/console/chat-routing"
import { ConnectionStatus } from "@/components/console/connection-status"
import { CopyButton } from "@/components/copy-button"
import { Field, Input } from "@/components/field"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import { sessionQuery } from "@/lib/api"
import { larkConnectionQuery, writeLarkCredentials } from "@/lib/connections"

const fields = [
  ["app_id", "App ID", "text"],
  ["app_secret", "App Secret", "password"],
  ["verification_token", "Verification Token", "password"],
  ["encrypt_key", "Encrypt Key", "password"],
] as const

export function LarkConnection() {
  const [params] = useSearchParams()
  const block = params.get("block") || undefined
  const query = larkConnectionQuery(block)
  const result = useQuery({ ...query, refetchInterval: 3000 })
  const { data: session } = useQuery(sessionQuery)
  const client = useQueryClient()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const data = result.data
  const details = data?.details
  const direct = details?.seen_chats.find(chat => chat.type === "p2p")

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session?.csrf || pending) return
    const form = event.currentTarget
    const values = new FormData(form)
    form.reset()
    setPending(true)
    setFailed(false)
    try {
      await writeLarkCredentials(session.csrf, block, values)
      setEditing(false)
    } catch {
      setFailed(true)
    } finally {
      await client.invalidateQueries({ queryKey: ["connection", "lark"] })
      setPending(false)
    }
  }

  return (
    <>
      <header className="flex items-center gap-3">
        <LogoTile kind="lark" className="size-10" />
        <div role={result.isError ? "alert" : "status"}>
          {details?.bot_name && <p className="wrap-anywhere text-heading-md">{details.bot_name}</p>}
          <ConnectionStatus state={result.isError ? "unavailable" : data?.state ?? "loading"}
            label={details?.request_verified && data?.state === "disconnected" ? "Request URL verified" : undefined} />
        </div>
        {result.isError && <Button variant="outline" onClick={() => void result.refetch()}>Retry</Button>}
      </header>
      {!result.isError && data?.state === "not_configured" && (
        <Button asChild><a href={`${siteUrl}/docs/setup/lark`}>Set up Feishu / Lark</a></Button>
      )}
      {!result.isError && details && (
        <>
          <dl className="max-w-144">
            <div className="grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5">
              <dt className="text-muted-foreground">Request URL</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <code className="wrap-anywhere text-mono-sm">{details.request_url}</code>
                <CopyButton text={details.request_url} label="Copy Request URL" />
              </dd>
            </div>
            {(details.owner_ids.length > 0 || direct) && (
              <div className="grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5">
                <dt className="text-muted-foreground">{details.owner_ids.length > 0 ? "Owner IDs" : "Latest direct sender"}</dt>
                <dd className="wrap-anywhere font-mono text-mono-sm">
                  {details.owner_ids.length > 0 ? details.owner_ids.join(", ") : direct?.user_id}
                </dd>
              </div>
            )}
          </dl>
          {details.credentials_saved && !editing
            ? <Button variant="outline" onClick={() => setEditing(true)}>Replace credentials</Button>
            : <form className="max-w-96 space-y-4" method="post" autoComplete="off" onSubmit={save}>
                {fields.map(([name, label, type]) => (
                  <Field key={name} label={label}>
                    <Input name={name} type={type} autoComplete="off" spellCheck={false} maxLength={512} required />
                  </Field>
                ))}
                <div className="flex gap-2">
                  <Button type="submit" disabled={pending || !session?.csrf}>Save credentials</Button>
                  {editing && <Button type="button" variant="outline" disabled={pending} onClick={() => { setEditing(false); setFailed(false) }}>Cancel</Button>}
                </div>
                {failed && <p role="alert" className="text-destructive">Credential save failed</p>}
              </form>
          }
          {data.block && <ChatRouting key={data.block} block={data.block} />}
        </>
      )}
    </>
  )
}
