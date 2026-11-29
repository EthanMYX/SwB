import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Languages } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useLocale, useT } from "@/i18n"
import { locales, names, type Locale } from "@/i18n/locales"
import { requestJson, sessionQuery } from "@/lib/api"

export function LanguagePicker() {
  const t = useT()
  const { locale, setLocale } = useLocale()
  const client = useQueryClient()
  const { mutate: saveLocale } = useMutation({
    scope: { id: "owner-locale" },
    mutationFn: ({ locale, csrf }: { locale: Locale; csrf: string }) =>
      requestJson("/api/settings/locale", (value): value is undefined => value === undefined, {
        method: "POST", csrf, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale }),
      }),
  })

  async function selectLocale(selected: Locale) {
    if (!await setLocale(selected).catch(() => false)) return
    const session = await client.fetchQuery(sessionQuery).catch(() => null)
    if (session?.signed_in && session.csrf) saveLocale({ locale: selected, csrf: session.csrf })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={t("common.language")}
          className="shrink-0 border-0 text-muted-foreground md:border [&>svg]:size-5 md:[&>svg]:size-4">
          <Languages aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={locale} onValueChange={value => {
          const selected = locales.find(candidate => candidate === value)
          if (selected) void selectLocale(selected)
        }}>
          {locales.map(language => (
            <DropdownMenuRadioItem key={language} value={language} lang={language}>{names[language]}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
