import { ChevronRight, Copy } from "lucide-react"
import { Collapsible } from "radix-ui"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n"

type PromptRowProps = {
  title: string
  version?: string
  prompt: string
}

export function PromptRow({ title, version, prompt }: PromptRowProps) {
  const t = useT()
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt)
      toast.success(t("common.copied"))
    } catch {
      toast.error(t("common.copyFailed"))
    }
  }

  return (
    <Collapsible.Root className="grid grid-cols-fill-auto items-center gap-x-3 border-b py-4">
      <Collapsible.Trigger className="group flex min-h-control min-w-0 flex-wrap items-center gap-2 rounded-sm text-left">
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none group-data-[state=open]:rotate-90" />
        <span className="min-w-0 text-heading-md wrap-anywhere">{title}</span>
        {version && <span className="font-mono text-mono-sm text-muted-foreground">{version}</span>}
      </Collapsible.Trigger>
      <Button variant="outline" size="sm" onClick={copy} aria-label={t("common.copyTitle", { title })}>
        <Copy aria-hidden /> {t("common.copy")}
      </Button>
      <Collapsible.Content className="col-span-2 min-w-0 py-3">
        <pre className="max-h-72 overflow-auto font-mono text-mono-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground" tabIndex={0}>
          {prompt}
        </pre>
      </Collapsible.Content>
    </Collapsible.Root>
  )
}
