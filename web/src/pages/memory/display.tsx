import { useT } from "../../i18n"
import { Actor } from "@/components/console/actor"
import { consoleIdentity } from "@/lib/console-identity"

export function useScopeName() {
  const t = useT()
  return (scope: string) => scope === "general" ? t("memory.generalScope") : scope.replace(/^(?:project|agent):/, "")
}

export function Author({ source, compact = false }: { source: string; compact?: boolean }) {
  const t = useT()
  return <Actor identity={consoleIdentity({ source }, t)} compact={compact} />
}
