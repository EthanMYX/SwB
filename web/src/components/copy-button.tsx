import { useEffect, useState } from "react"
import { Check, Copy } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n"

export function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timeout = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timeout)
  }, [copied])
  const Icon = copied ? Check : Copy
  return (
    <Button
      variant="ghost" size="icon" className="size-6 text-muted-foreground hover:text-foreground"
      aria-label={copied ? t("common.copied") : label} title={copied ? t("common.copied") : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          toast.success(t("common.copied"))
        } catch {
          toast.error(t("common.copyFailed"))
        }
      }}
    >
      <Icon aria-hidden />
    </Button>
  )
}
