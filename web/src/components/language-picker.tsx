import { Languages } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useLocale, useT } from "@/i18n"
import { locales, names } from "@/i18n/locales"

export function LanguagePicker() {
  const t = useT()
  const { locale, setLocale } = useLocale()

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
          if (selected) setLocale(selected)
        }}>
          {locales.map(language => (
            <DropdownMenuRadioItem key={language} value={language} lang={language}>{names[language]}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
