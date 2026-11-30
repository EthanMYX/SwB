import { useQuery } from "@tanstack/react-query"
import { ChatRouting } from "@/components/console/chat-routing"
import { ConnectionStatus } from "@/components/console/connection-status"
import { DataState } from "@/components/data-state"
import { LogoTile } from "@/components/logo-tile"
import { connectorBrands } from "@/lib/connector-kind"
import { connectionQuery } from "@/lib/connections"
import { useT } from "../../i18n"

export function MatrixConnection() {
  const t = useT()
  const result = useQuery(connectionQuery("matrix"))
  if (result.isPending) return <DataState kind="loading" />
  if (result.isError) return <DataState kind="error" message={t("connections.statusUnavailable", { name: connectorBrands.matrix })} onRetry={() => void result.refetch()} />
  const { block, details, state } = result.data
  return (
    <>
      <header className="flex items-center gap-3">
        <LogoTile kind="matrix" className="size-10" />
        <ConnectionStatus state={state} />
      </header>
      {details && (
        <dl className="max-w-120">
          <div className="grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5">
            <dt className="text-muted-foreground">{t("connections.matrix.homeserver")}</dt>
            <dd className="wrap-anywhere font-mono text-mono-sm">{details.homeserver}</dd>
          </div>
          {details.bot_user_id && (
            <div className="grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5">
              <dt className="text-muted-foreground">{t("connections.matrix.botUserId")}</dt>
              <dd className="wrap-anywhere font-mono text-mono-sm">{details.bot_user_id}</dd>
            </div>
          )}
        </dl>
      )}
      {block && <ChatRouting key={block} block={block} />}
    </>
  )
}
