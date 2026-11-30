import { useEffect, useState } from "react"
import { ExternalLink } from "lucide-react"
import { DataState } from "@/components/data-state"
import { Button } from "@/components/ui/button"
import { useFormat, useT } from "@/i18n"

function validClaimUrl(value: string) {
  try {
    const url = new URL(value, window.location.origin)
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    if (url.protocol !== "https:" && !localHttp) return null
    if (!/^\/(?:claim|routines\/claim)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) || url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

function duration(seconds: number, number: ReturnType<typeof useFormat>["number"]) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const twoDigits: Intl.NumberFormatOptions = { minimumIntegerDigits: 2 }
  const remainder = number(seconds % 60, twoDigits)
  return hours > 0 ? `${number(hours)}:${number(minutes, twoDigits)}:${remainder}` : `${number(minutes)}:${remainder}`
}

type ClaimLinkProps = { url: string; expiresAt: string; label?: string; primary?: boolean }

export function ClaimLink({ url, expiresAt, label, primary = false }: ClaimLinkProps) {
  const t = useT()
  const { number } = useFormat()
  const expiry = Date.parse(expiresAt)
  const href = validClaimUrl(url)
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((expiry - now) / 1000))

  useEffect(() => {
    if (!href || !Number.isFinite(expiry) || seconds === 0) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expiry - (seconds - 1) * 1000 - Date.now()))
    return () => window.clearTimeout(timer)
  }, [href, expiry, seconds])

  if (!href || !Number.isFinite(expiry)) {
    return <DataState kind="error" message={t("claim.unavailable")} />
  }

  return (
    <div className="flex flex-col items-start gap-2 border-b py-3">
      {seconds > 0 ? (
        <>
          <code className="max-w-full font-mono text-mono-sm wrap-anywhere">{href}</code>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-body-sm tabular-nums text-muted-foreground" role="timer">{t("claim.expiresIn", { duration: duration(seconds, number) })}</span>
            <Button asChild variant={primary ? "default" : "outline"}>
              <a href={href} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden /> {label ?? t("claim.enterToken")}<span className="sr-only">{t("common.opensInNewTab")}</span>
              </a>
            </Button>
          </div>
        </>
      ) : <span role="status" className="text-body-sm text-muted-foreground">{t("claim.expired")}</span>}
    </div>
  )
}
