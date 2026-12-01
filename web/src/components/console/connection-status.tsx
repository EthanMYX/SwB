import { Lamp } from "@/components/console/lamp"
import type { ConnectionState } from "@/lib/connections"
import { useT } from "../../i18n"
import type { MessageKey } from "../../i18n/runtime"

const labels = {
  connected: "connections.connected",
  disconnected: "connections.disconnected",
  not_configured: "connections.setupPending",
  in_use_elsewhere: "connections.botInUseElsewhere",
  loading: "common.loading",
  unavailable: "connections.unavailable",
} as const satisfies Record<ConnectionState | "loading" | "unavailable", MessageKey>

export function ConnectionStatus({ state, label }: { state: ConnectionState | "loading" | "unavailable"; label?: string }) {
  const t = useT()
  return (
    <span className="inline-flex items-center gap-2 text-body-sm text-muted-foreground">
      <Lamp state={state === "connected" ? "on" : "off"} />
      {label ?? t(labels[state])}
    </span>
  )
}
