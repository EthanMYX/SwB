import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"
import { Link } from "react-router-dom"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { agentLogo, agentToolLabel, sessionIdentity } from "@/lib/agent-identity"
import { cn } from "@/lib/utils"
import type { Mode, ModeChanges, ModeRow, ModesStatus, ModeTarget, TriageAction } from "@/lib/channel-modes"
import { useFormat, useT } from "../../i18n"
import type { MessageKey } from "../../i18n/runtime"

const modeLabel = {
  off: "channelModes.off", watch: "channelModes.watch", assist: "channelModes.assist",
  triage: "channelModes.triage", work: "channelModes.work", inherit: "channelModes.inherit",
} as const satisfies Record<ModeChanges["mode"], MessageKey>
const sources = {
  override: "channelModes.override", channel: "channelModes.fromChannel", space: "channelModes.fromSpace",
  project: "channelModes.fromProject", default: "channelModes.default", legacy: "channelModes.fromEarlierSettings",
} as const satisfies Record<ModeRow["source"], MessageKey>
const actionLabel = {
  reply: "channelModes.reply", label: "channelModes.label", comment: "channelModes.comment",
  open_issue: "channelModes.openIssue", link_duplicate: "channelModes.linkDuplicate", notify_owner: "channelModes.notifyOwner",
} as const satisfies Record<TriageAction, MessageKey>
const issueActions = new Set<TriageAction>(["label", "comment", "open_issue", "link_duplicate"])
const menuButton = cn("min-h-8 max-w-full justify-between gap-2 px-2 [&_svg]:size-3.5")
const settingsUrl = /^https:\/\/github\.com\/(?:organizations\/[\w-]+\/)?settings\/installations\/\d+$/

export function rowName(row: ModeRow) {
  return row.name ?? (row.channel || row.space)
}

export function modeOptions(row: ModeRow, status: ModesStatus) {
  return row.kind === "dm" ? status.schema.dm_modes : status.schema.modes
}

export function ModeMenu({ label, value, options, reset, disabled, onChange }: {
  label: string; value?: ModeChanges["mode"]; options: Mode[]; reset: boolean; disabled: boolean;
  onChange: (value: ModeChanges["mode"]) => void
}) {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={menuButton} aria-label={label} disabled={disabled}>
          {t(value ? modeLabel[value] : "console.mode")} <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={value ?? ""} onValueChange={next => {
          if (next === "inherit" || options.includes(next as Mode)) onChange(next as ModeChanges["mode"])
        }}>
          {options.map(mode => <DropdownMenuRadioItem key={mode} value={mode}>{t(modeLabel[mode])}</DropdownMenuRadioItem>)}
          {reset && <><DropdownMenuSeparator /><DropdownMenuRadioItem value="inherit">{t("channelModes.resetToInherit")}</DropdownMenuRadioItem></>}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function targetIdentity(target: ModeTarget) {
  if (target.kind === "session") return sessionIdentity({
    name: target.name, kind: target.agent || target.persona?.id || target.block || target.kind,
    harness: target.harness, detail: target.detail, avatarUrl: target.console_avatar_url,
  })
  return {
    label: target.kind === "agent" ? agentToolLabel(target.name) : target.name,
    kind: target.kind === "agent" ? agentLogo(target.id) : target.kind,
    avatarUrl: target.console_avatar_url,
  }
}

function TargetIdentity({ identity }: { identity: ReturnType<typeof targetIdentity> }) {
  return (
    <>
      <LogoTile kind={identity.kind} avatarUrl={identity.avatarUrl} className="size-4.5" />
      <span className="min-w-0 truncate">{identity.label}</span>
    </>
  )
}

export function TargetMenu({ label, address, targets, unavailable, busy, bulk, disabled, onChange }: {
  label: string; address?: string | null; targets: ModeTarget[]; unavailable: boolean; busy: boolean; bulk?: boolean;
  disabled: boolean; onChange: (address: string) => void
}) {
  const t = useT()
  const format = useFormat()
  const key = address?.toLowerCase()
  const active = key ? targets.find(target => target.address.toLowerCase() === key || target.slugs.includes(key)) : null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={menuButton} aria-label={label} title={address || undefined} disabled={disabled}>
          {active ? <TargetIdentity identity={targetIdentity(active)} />
            : <span className="truncate">{t(bulk ? "console.target" : address === "" ? "channelModes.inheritTarget"
              : address ? "channelModes.agentUnavailable" : "channelModes.chooseTarget")}</span>}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-channel-menu">
        <DropdownMenuRadioGroup value={active?.address ?? (address === "" ? "" : undefined)}
          onValueChange={onChange}>
          <DropdownMenuRadioItem value="">{t("channelModes.inheritTarget")}</DropdownMenuRadioItem>
          {targets.map(target => {
            const identity = targetIdentity(target)
            return <DropdownMenuRadioItem key={target.address} value={target.address} title={target.address} textValue={identity.label}>
              <TargetIdentity identity={identity} />
            </DropdownMenuRadioItem>
          })}
        </DropdownMenuRadioGroup>
        {(busy || unavailable || targets.length === 0) && (
          <div className="px-2.5 py-2 text-caption text-muted-foreground" role="status">
            {unavailable ? t("channelModes.targetsUnavailable") : busy ? t("channelModes.loadingTargets")
              : t("channelModes.availableTargets", { count: format.number(0) })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function issuePermissions(row: ModeRow, status: ModesStatus) {
  const repos = row.kind === "repo" && row.channel ? [row.channel] : status.spaces
    .filter(entry => entry.kind === "repo" && row.project && entry.project === row.project && entry.channel)
    .map(entry => entry.channel)
  const installations = status.github?.installations ?? []
  const matching = installations.filter(entry => (!entry.block || row.kind !== "repo" || row.block === entry.block)
    && entry.repositories.some(repo => repos.includes(repo)))
  const canWrite = Boolean((row.kind === "repo" || row.project) && (installations.length
    ? matching.some(entry => entry.permissions.issues === "write")
    : status.github?.installation?.issues === "write"))
  const urls = [...new Set(matching.map(entry => entry.permissions_url).filter(url => url && settingsUrl.test(url)))]
  return { canWrite, url: urls.length === 1 ? urls[0] : null }
}

export function ChannelModeRow({ row, status, targets, targetsUnavailable, targetsBusy, draft, error, selected, busy, onSelect, onChange }: {
  row: ModeRow; status: ModesStatus; targets: ModeTarget[]; targetsUnavailable: boolean; targetsBusy: boolean;
  draft?: Partial<ModeChanges>; error?: MessageKey; selected: boolean; busy: boolean;
  onSelect: () => void; onChange: (changes: Partial<ModeChanges>) => void
}) {
  const t = useT()
  const format = useFormat()
  const detailId = useId()
  const [open, setOpen] = useState(false)
  const name = rowName(row)
  const mode = draft?.mode ?? row.mode
  const inherited = mode === "inherit"
  const target = draft?.target ?? row.target
  const actions = draft?.actions ?? row.triage_actions ?? (row.mode === "triage" ? row.actions : ["reply"])
  const space = row.space === name || row.space === row.channel ? null : row.space
  const issue = issuePermissions(row, status)
  const rowCell = cn("self-center py-1 md:py-2 md:pr-3")
  return (
    <>
      <tr className="border-b max-md:grid max-md:grid-cols-auto-fill-auto max-md:gap-x-2 max-md:py-2">
        <td className={rowCell}>
          <input type="checkbox" aria-label={t("channelModes.selectChannel", { name })} checked={selected} onChange={onSelect} disabled={busy}
            className="size-4 align-middle accent-primary" />
        </td>
        <td className={rowCell}>
          <div className="flex min-w-0 items-center gap-2">
            <LogoTile kind={row.kind === "repo" ? "github" : row.block} className="size-5" />
            <span className="min-w-0 wrap-anywhere text-label-sm">{name}</span>
          </div>
          {space && <div className="ps-7 text-caption wrap-anywhere text-muted-foreground">{space}</div>}
        </td>
        <td className={rowCell}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ModeMenu label={t("channelModes.modeForChannel", { name })} value={mode} options={modeOptions(row, status)}
              reset={row.override_channel != null || !!draft} disabled={busy} onChange={value => onChange({ mode: value })} />
            {!draft?.mode && <span className="text-caption text-muted-foreground">{t(sources[row.source])}</span>}
          </div>
        </td>
        <td className={`${rowCell} max-md:col-start-2`}>
          <TargetMenu label={t("channelModes.targetForChannel", { name })} address={target} targets={targets}
            unavailable={targetsUnavailable} busy={targetsBusy} disabled={busy || inherited}
            onChange={address => onChange({ target: address })} />
        </td>
        <td className={`${rowCell} text-right`}>
          <Button variant="ghost" size="sm" className="min-h-8 px-2 text-muted-foreground hover:text-foreground"
            aria-label={t("channelModes.detailsForChannel", { name })} aria-expanded={open} aria-controls={detailId} onClick={() => setOpen(!open)}>
            {t("channelModes.details")} <ChevronDown aria-hidden className={open ? "rotate-180" : undefined} />
          </Button>
        </td>
      </tr>
      {error && <tr className="border-b max-md:block"><td colSpan={5} className="pb-2 ps-7"><p role="alert" className="text-destructive">{t(error)}</p></td></tr>}
      <tr id={detailId} hidden={!open} className="border-b max-md:[&:not([hidden])]:block">
        <td colSpan={5} className="space-y-3 py-3 ps-7 max-md:block">
          {row.digest && (
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
              <div className="flex gap-1"><dt className="text-muted-foreground">{t("channelModes.pendingMessages")}</dt>
                <dd>{format.number(row.digest.pending, { useGrouping: false })}</dd></div>
              {row.digest.next_at !== null && <div className="flex gap-1"><dt className="text-muted-foreground">{t("channelModes.nextReport")}</dt>
                <dd>{format.date(row.digest.next_at * 1000, { dateStyle: "medium", timeStyle: "short" })}</dd></div>}
              <div className="flex gap-1"><dt className="text-muted-foreground">{t("channelModes.destination")}</dt>
                <dd><Link to="/inbox" className="underline">{t("nav.inbox")}</Link></dd></div>
            </dl>
          )}
          {status.schema.actions.length > 0 && row.kind !== "dm" && (
            <fieldset>
              <legend className="text-label-sm">{t("channelModes.triageActions")}</legend>
              <div className="mt-1 grid max-w-170 gap-x-6 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-3">
                {status.schema.actions.map(action => (
                  <label key={action} className="flex min-h-9 items-center justify-between gap-2 border-b py-1.5 has-disabled:text-muted-foreground">
                    <span>{t(actionLabel[action])}</span>
                    <input role="switch" type="checkbox" checked={actions.includes(action)} className="peer sr-only"
                      disabled={busy || mode !== "triage" || (issueActions.has(action) && !issue.canWrite)}
                      onChange={event => onChange({ actions: event.currentTarget.checked
                        ? [...actions, action] : actions.filter(value => value !== action) })} />
                    <span aria-hidden className="relative h-4.5 w-8 shrink-0 rounded-full border border-border-strong bg-muted before:absolute before:top-0.5 before:left-0.5 before:size-3 before:rounded-full before:bg-muted-foreground peer-checked:bg-foreground peer-checked:before:translate-x-3.5 peer-checked:before:bg-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-45" />
                  </label>
                ))}
              </div>
              {!issue.canWrite && issue.url && <a href={issue.url} target="_blank" rel="noreferrer"
                className="mt-2 inline-block underline underline-offset-2">{t("console.reviewPermissions")}</a>}
            </fieldset>
          )}
        </td>
      </tr>
    </>
  )
}
