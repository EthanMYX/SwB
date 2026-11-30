import { LoaderCircle } from "lucide-react"
import { ReportIssueButton } from "@/components/issue-report-button"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n"
import { cn } from "@/lib/utils"

export type DataStateProps = (
  | { kind: "loading"; message?: string }
  | { kind: "error"; message?: string; onRetry?: () => void }
  | { kind: "empty"; message?: string }
) & { className?: string }

const messages = { loading: "common.loading", error: "errors.dataUnavailable", empty: "common.emptyResults" } as const

export function DataState(props: DataStateProps) {
  const t = useT()
  const { kind, className, message = t(messages[kind]) } = props
  return (
    <div className={cn("flex flex-wrap items-center gap-2 py-5 text-body-sm text-muted-foreground", className)}>
      <span className="flex items-center gap-2" role={kind === "error" ? "alert" : "status"}>
        {kind === "loading" && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
        {message}
      </span>
      {props.kind === "error" && props.onRetry && (
        <Button variant="outline" onClick={props.onRetry}>{t("common.retry")}</Button>
      )}
      {kind === "error" && <ReportIssueButton compact />}
    </div>
  )
}
