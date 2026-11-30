import { Lock, LockOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useT } from "../../i18n"

type LockToggleProps = {
  shared: boolean
  resource: string
  onSharedChange?: (shared: boolean) => void
  className?: string
}

export function LockToggle({ shared, resource, onSharedChange, className }: LockToggleProps) {
  const t = useT()
  const Icon = shared ? LockOpen : Lock
  const status = shared ? t("console.shared") : t("console.private")

  if (!onSharedChange) {
    return (
      <span className={cn("inline-grid size-10 shrink-0 place-items-center", className)} title={status}>
        <Icon aria-hidden className="size-4" />
        <span className="sr-only">{t(shared ? "console.sharedResource" : "console.privateResource", { resource })}</span>
      </span>
    )
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={t("console.shareResource", { resource })}
      aria-pressed={shared}
      title={status}
      onClick={() => onSharedChange(!shared)}
    >
      <Icon aria-hidden className={cn(shared && "text-ring")} />
    </Button>
  )
}
