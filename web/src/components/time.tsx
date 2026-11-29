import { cn } from "@/lib/utils"
import { useFormat, useLocale, useT } from "@/i18n"

const DAY = 86_400_000

export function Time({ value, className }: { value: string | number | Date | null | undefined; className?: string }) {
  const t = useT()
  const format = useFormat()
  const { locale } = useLocale()
  if (value === null || value === undefined) return null
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return null
  const age = Date.now() - at.getTime()
  const minutes = Math.floor(age / 60_000)
  let label: string
  if (age < 0 || age >= DAY) label = format.date(at, { month: "short", day: "numeric" })
  else if (minutes === 0) label = t("time.now")
  else {
    label = minutes < 60 ? format.relativeTime(-minutes, "minute", { style: "short" })
      : format.relativeTime(-Math.floor(minutes / 60), "hour", { style: "short" })
    if (locale === "en") label = label.replace("min.", "min").replace("hr.", "h")
  }
  return (
    <time dateTime={at.toISOString()} title={format.date(at, { dateStyle: "medium", timeStyle: "short" })} className={cn("text-body-sm tabular-nums text-muted-foreground", className)}>
      {label}
    </time>
  )
}
