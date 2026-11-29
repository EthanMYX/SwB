import { useT } from "../../i18n"
import { Logo } from "@/components/logo"

export function useScopeName() {
  const t = useT()
  return (scope: string) => scope === "general" ? t("memory.generalScope") : scope.replace(/^(?:project|agent):/, "")
}

export function Author({ source, compact = false }: { source: string; compact?: boolean }) {
  const t = useT()
  if (!source) return null
  const owner = source.startsWith("admin:") || source === "key:owner"
  const name = owner ? t("memory.owner") : source
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Logo kind={owner ? "owner" : source} className={compact ? "size-4" : "size-5"} />
      <span className="truncate" title={name}>{name}</span>
    </span>
  )
}
