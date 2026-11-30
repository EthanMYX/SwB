import { useId, useRef, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ExternalLink, ImagePlus, X } from "lucide-react"
import { PRODUCT_NAME } from "@/app/brand"
import { DataState } from "@/components/data-state"
import { Field, Input } from "@/components/field"
import { SwbIcon } from "@/components/swb-icon"
import { Button } from "@/components/ui/button"
import { ApiError, sessionQuery } from "@/lib/api"
import { botIdentitiesQuery, saveBotIdentity, type BotIdentity, type IdentityChange, type IdentityPlatform } from "@/lib/bot-identities"
import { connectorBrands } from "@/lib/connector-kind"
import { connectionQuery } from "@/lib/connections"
import { cn } from "@/lib/utils"
import { useFormat, useT } from "../../i18n"
import type { MessageKey } from "../../i18n/runtime"

const imageTypes = ["image/png", "image/jpeg", "image/webp"]
const imageFormats = { png: "PNG", jpeg: "JPEG", webp: "WebP" }
const imageLimit = 2 * 1024 * 1024
const largestSide = 2048
const nameLimits = { discord: 32, telegram: 64, slack: 80 }
const errors: Record<string, MessageKey | undefined> = {
  invalid_identity: "botIdentity.invalidName",
  invalid_icon: "botIdentity.invalidIcon",
  request_too_large: "botIdentity.imageTooLarge",
  missing_permission: "botIdentity.missingPermission",
  csrf: "botIdentity.reload",
  identity_unavailable: "botIdentity.identityUnavailable",
}
type Problem = { field?: "name" | "image"; key: MessageKey }

function IdentityForm({ platform, identity, csrf, pending, submit, space }: {
  platform: IdentityPlatform
  identity: BotIdentity
  csrf: string | null
  pending: boolean
  submit: (change: IdentityChange) => Promise<unknown>
  space?: { id: string; name: string }
}) {
  const t = useT()
  const format = useFormat()
  const picker = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const [draftName, setDraftName] = useState<string | null>(null)
  const [draftPosting, setDraftPosting] = useState<boolean | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loadFailure, setLoadFailure] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [reading, setReading] = useState(false)
  const [action, setAction] = useState<"save" | "reset" | null>(null)
  const name = draftName ?? identity.name
  const storedPosting = identity.post_every_agent ?? false
  const posting = draftPosting ?? storedPosting
  const postingChanged = Boolean(space) && platform !== "telegram" && posting !== storedPosting
  const source = preview ?? identity.icon_url
  const dirty = name.trim() !== identity.name || preview !== null || postingChanged
  const disabled = !csrf || !identity.can_edit || pending || action !== null || reading
  const imageDisabled = disabled || identity.can_edit_icon === false
  const nameMin = platform === "discord" && !space ? 2 : 1
  const nameMax = nameLimits[platform]
  const imageSize = () => format.number(imageLimit / (1024 * 1024), { style: "unit", unit: "megabyte", unitDisplay: "short" })
  let problemText: string | undefined
  if (problem) {
    switch (problem.key) {
      case "botIdentity.invalidIcon":
        problemText = t(problem.key, { ...imageFormats, size: imageSize() })
        break
      case "botIdentity.unsupportedImage":
        problemText = t(problem.key, imageFormats)
        break
      case "botIdentity.imageTooLarge":
        problemText = t(problem.key, { size: imageSize() })
        break
      case "botIdentity.imageDimensions":
        problemText = t(problem.key, { size: format.number(largestSide, { useGrouping: false }) })
        break
      case "botIdentity.nameLength":
        problemText = t(problem.key, { min: format.number(nameMin), max: format.number(nameMax) })
        break
      default:
        problemText = t(problem.key)
    }
  }

  async function chooseImage(file: File) {
    setProblem(null)
    if (!imageTypes.includes(file.type)) {
      setProblem({ field: "image", key: "botIdentity.unsupportedImage" })
      return
    }
    if (file.size > imageLimit) {
      setProblem({ field: "image", key: "botIdentity.imageTooLarge" })
      return
    }
    setReading(true)
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject()
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const image = new Image()
      image.src = url
      await image.decode()
      if (Math.max(image.naturalWidth, image.naturalHeight) > largestSide) {
        setProblem({ field: "image", key: "botIdentity.imageDimensions" })
        return
      }
      setLoadFailure(null)
      setPreview(url)
    } catch {
      setProblem({ field: "image", key: "botIdentity.invalidImage" })
    } finally {
      setReading(false)
    }
  }

  async function save(reset: boolean) {
    if (disabled || (reset ? !identity.overridden : !dirty)) return
    const nextName = name.trim()
    const nameLength = Array.from(nextName).length
    if (!reset && (nameLength < nameMin || nameLength > nameMax)) {
      setProblem({ field: "name", key: "botIdentity.nameLength" })
      return
    }
    setProblem(null)
    setAction(reset ? "reset" : "save")
    const placement = space ? { space: space.id } : {}
    try {
      await submit(reset ? { ...placement, reset: true } : {
        ...placement,
        ...(nextName !== identity.name ? { name: nextName } : {}),
        ...(preview ? { icon: preview.slice(preview.indexOf(",") + 1) } : {}),
        ...(postingChanged ? { post_every_agent: posting } : {}),
      })
      setDraftName(null)
      setDraftPosting(null)
      setPreview(null)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined
      setProblem({
        field: code === "invalid_icon" ? "image" : code === "invalid_identity" ? "name" : undefined,
        key: (code && Object.hasOwn(errors, code) ? errors[code] : undefined) ?? (reset ? "botIdentity.resetFailed" : "botIdentity.saveFailed"),
      })
    } finally {
      setAction(null)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save(false)
  }

  return (
    <form aria-label={space?.name ?? t("botIdentity.title")} onSubmit={onSubmit} className="border-b py-3">
      {space && <h3 className="mb-2 wrap-anywhere text-label-sm">{space.name}</h3>}
      <div className="grid items-end gap-x-4 gap-y-3 md:grid-cols-auto-fill-auto">
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative shrink-0">
            <span className="grid size-12 place-items-center overflow-hidden rounded-md border border-border bg-surface">
              {loadFailure === source ? (
                <span role="img" aria-label={t("botIdentity.currentIcon")}><SwbIcon className="size-8" /></span>
              ) : (
                <img src={source} alt={t(preview ? "botIdentity.imagePreview" : "botIdentity.currentIcon")} className="size-full object-cover"
                  onError={() => setLoadFailure(source)} />
              )}
            </span>
            {preview && (
              <Button size="icon" variant="outline" disabled={disabled} aria-label={t("botIdentity.discardImage")}
                onClick={() => { setPreview(null); setProblem(null) }}
                className="absolute -end-1 -top-1 size-6 [&_svg]:size-3">
                <X aria-hidden />
              </Button>
            )}
          </div>
          <input
            ref={picker} type="file" hidden accept={imageTypes.join(",")} disabled={imageDisabled}
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (file) void chooseImage(file)
            }}
          />
          <Button variant="outline" disabled={imageDisabled} onClick={() => picker.current?.click()}
            aria-describedby={problem?.field === "image" ? problemId : undefined} className="min-h-9">
            <ImagePlus aria-hidden /> {t("botIdentity.chooseImage")}
          </Button>
        </div>
        <Field label={t("console.name")} className={cn("min-w-0 md:pb-1.5", space && "md:col-span-2")}>
          <Input value={name} disabled={disabled} autoComplete="off" className="h-9 py-0 disabled:text-muted-foreground"
            aria-invalid={problem?.field === "name" || undefined}
            aria-describedby={problem?.field === "name" ? problemId : undefined}
            onChange={event => {
              setDraftName(event.currentTarget.value)
              if (problem?.field === "name") setProblem(null)
            }} />
        </Field>
        {space && (
          <label className="flex min-h-9 w-fit max-w-full cursor-pointer items-center gap-2 text-label-sm has-disabled:cursor-default has-disabled:text-muted-foreground md:col-span-2">
            <input role="switch" type="checkbox" className="peer sr-only" checked={posting}
              disabled={disabled || platform === "telegram"}
              onChange={event => setDraftPosting(event.currentTarget.checked)} />
            <span aria-hidden className="relative h-4.5 w-8 shrink-0 rounded-full border border-border-strong bg-muted before:absolute before:top-0.5 before:left-0.5 before:size-3 before:rounded-full before:bg-muted-foreground peer-checked:bg-foreground peer-checked:before:translate-x-3.5 peer-checked:before:bg-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-45" />
            {t("botIdentity.postEveryAgent")}
          </label>
        )}
        <div className={cn("flex justify-end gap-2", space ? "md:col-start-3 md:row-start-2" : "md:pb-1.5")}>
          <Button variant="ghost" disabled={disabled || !identity.overridden} onClick={() => void save(true)}
            title={space ? t("botIdentity.resetToBlock") : t("botIdentity.resetToDefault", { product: PRODUCT_NAME })} className="min-h-9">
            {t(action === "reset" ? "botIdentity.resetting" : "botIdentity.reset")}
          </Button>
          <Button type="submit" disabled={disabled || !dirty} className="min-h-9">{t(action === "save" ? "console.saving" : "console.save")}</Button>
        </div>
      </div>
      {!identity.can_edit && identity.permissions_url && (
        <div className="mt-2 text-caption text-muted-foreground">
          <a className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
            href={identity.permissions_url} target="_blank" rel="noreferrer">
            {platform === "slack" ? t("botIdentity.slackPermissions", { slack: connectorBrands.slack })
              : t("console.reviewPermissions")} <ExternalLink aria-hidden className="size-3" />
          </a>
        </div>
      )}
      {problem && <p id={problemId} role="alert" className="mt-2 text-caption text-destructive">{problemText}</p>}
    </form>
  )
}

export function BotIdentityEditors({ block, platform }: { block: string; platform: IdentityPlatform }) {
  const t = useT()
  const heading = useId()
  const spaceHeading = useId()
  const client = useQueryClient()
  const { data: session } = useQuery(sessionQuery)
  const query = botIdentitiesQuery(block, platform)
  const result = useQuery(query)
  const csrf = session?.csrf ?? null
  const save = useMutation({
    scope: { id: `bot-identities/${block}` },
    mutationFn: (change: IdentityChange) => {
      if (!csrf) throw new Error("A CSRF token is required")
      return saveBotIdentity(block, platform, csrf, change)
    },
    onMutate: () => client.cancelQueries({ queryKey: query.queryKey }),
    onSuccess: data => {
      client.setQueryData(query.queryKey, data)
      void client.invalidateQueries({ queryKey: connectionQuery(platform).queryKey })
    },
    onError: error => {
      if (error instanceof ApiError && error.code === "missing_permission") {
        void client.invalidateQueries({ queryKey: query.queryKey })
      }
    },
  })

  return (
    <div className="max-w-180 space-y-6 md:space-y-8">
      <section aria-labelledby={heading}>
        <h2 id={heading} className="text-heading-md">{t("botIdentity.title")}</h2>
        {result.isPending ? <DataState kind="loading" />
          : result.data ? <IdentityForm platform={platform} identity={result.data.identity} csrf={csrf}
            pending={save.isPending} submit={save.mutateAsync} />
            : <DataState kind="error" message={t("botIdentity.unavailable")} onRetry={() => void result.refetch()} />}
      </section>
      {Boolean(result.data?.spaces.length) && (
        <section aria-labelledby={spaceHeading}>
          <h2 id={spaceHeading} className="text-heading-md">{t("botIdentity.spaceIdentities")}</h2>
          {result.data?.spaces.map(space => <IdentityForm key={space.id} space={space} platform={platform}
            identity={space.identity} csrf={csrf} pending={save.isPending} submit={save.mutateAsync} />)}
        </section>
      )}
    </div>
  )
}
