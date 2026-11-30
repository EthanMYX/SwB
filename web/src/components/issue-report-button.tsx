import { Bug } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n"
import { useIssueReport } from "@/lib/issue-report"

export function ReportIssueButton({ notice, compact = false }: { notice?: string | null; compact?: boolean }) {
  const t = useT()
  const report = useIssueReport()
  if (!report) return null
  const label = t("issueReport.action")
  return compact ? (
    <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={label} title={label} onClick={() => report({ notice })}>
      <Bug aria-hidden />
    </Button>
  ) : (
    <Button variant="ghost" size="sm" onClick={() => report({ notice })}>
      <Bug aria-hidden />{label}
    </Button>
  )
}
