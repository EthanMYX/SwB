import { useLayoutEffect, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ExternalLink } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { connectionName, isConnectionPlatform, type ConnectionPlatform } from "@/app/navigation"
import { BotIdentityEditors } from "@/components/console/bot-identity"
import { ChannelModeTable } from "@/components/console/channel-mode-table"
import { ChatRouting } from "@/components/console/chat-routing"
import { ConnectionStatus } from "@/components/console/connection-status"
import { CopyButton } from "@/components/copy-button"
import { DataState } from "@/components/data-state"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import { channelModesQuery, type ModeRow, type ModesStatus } from "@/lib/channel-modes"
import { connectorBrands } from "@/lib/connector-kind"
import { connectionQuery, type DiscordDetails, type StatusPlatform, type TelegramDetails, type Webhook } from "@/lib/connections"
import { cn } from "@/lib/utils"
import { IMessageConnection } from "@/pages/connections/imessage"
import { MatrixConnection } from "@/pages/connections/matrix"
import { WeChatConnection } from "@/pages/connections/wechat"
import { LarkConnection } from "@/pages/connections/lark"
import { useFormat, useT } from "../i18n"
import { formatServerMessage, type MessageKey } from "../i18n/runtime"

const cell = "py-3 pe-3 align-top wrap-anywhere"
const identityRow = "grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5"
const chatStates = {
  direct: "connections.directMessages", listening: "connections.listening", unlisted: "connections.unlisted",
} as const satisfies Record<TelegramDetails["chats"][number]["listen"], MessageKey>
const chatTypes: Record<string, MessageKey | undefined> = {
  channel: "connections.chatChannel", group: "connections.chatGroup", private: "connections.chatPrivate",
  supergroup: "connections.chatSupergroup",
}
const slackIntake = { socket: "connections.socketMode", poll: "connections.polling" } as const satisfies Record<"socket" | "poll", MessageKey>

function StatusTable({ label, headings, children, compact = false, wide = false }: {
  label: string; headings: string[]; children: ReactNode; compact?: boolean; wide?: boolean
}) {
  const widths = wide ? [] : headings.length === 4 ? ["w-3/10", "w-1/4", "w-1/5"]
    : [cn("w-9/25 md:w-2/5"), cn("w-13/50 md:w-auto")]
  return (
    <table aria-label={label} className={cn("mt-1 w-full border-collapse text-left", wide ? "min-w-205" : "table-fixed")}>
      <thead className={compact ? "hidden md:table-header-group" : undefined}>
        <tr className="border-b text-caption text-muted-foreground">
          {headings.map((heading, index) => (
            <th key={heading} scope="col" className={`py-2 pe-2 font-normal ${widths[index] ?? ""}`}>{heading}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

function ChannelRow({ name, type, mapping, mode }: {
  name: ReactNode; type?: string; mapping: string | null; mode: string
}) {
  const columns = type ? 4 : 3
  const desktopCell = cn(cell, "hidden md:table-cell")
  const leading = (
    <>
      <td className={desktopCell}>{name}</td>
      {type && <td className={`${desktopCell} text-muted-foreground`}>{type}</td>}
      <td className={`${desktopCell} font-mono text-mono-sm text-muted-foreground`}>{mapping}</td>
    </>
  )
  return (
    <tr className="border-b">
      {leading}
      <td className={`${desktopCell} text-muted-foreground`}>{mode}</td>
      <td colSpan={columns} className="py-3 md:hidden">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 wrap-anywhere text-label-sm">{name}</span>
          <span className="shrink-0 text-muted-foreground">{mode}</span>
        </div>
        {(mapping || type) && (
          <div className="mt-1 flex flex-wrap gap-x-3 text-caption text-muted-foreground">
            {mapping && <span className="wrap-anywhere font-mono">{mapping}</span>}
            {type && <span>{type}</span>}
          </div>
        )}
      </td>
    </tr>
  )
}

function DiscordServers({ guilds, rows, status }: { guilds: DiscordDetails["guilds"]; rows: ModeRow[]; status?: ModesStatus | null }) {
  const t = useT()
  return (
    <section aria-labelledby="discord-servers">
      <h2 id="discord-servers" className="text-heading-md">{t("connections.servers")}</h2>
      {guilds.length > 0 && (
        <div className="mt-4 space-y-6">
          {guilds.map(guild => {
            const editable = rows.filter(row => row.space === guild.space && guild.channels.some(channel => channel.id === row.channel))
            const other = guild.channels.filter(channel => !editable.some(row => row.channel === channel.id))
            const name = guild.name ?? guild.id
            const label = t("connections.channelsIn", { name })
            return (
            <section key={guild.id} aria-labelledby={`discord-server-${guild.id}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 id={`discord-server-${guild.id}`} className="wrap-anywhere text-label-sm">{name}</h3>
                {guild.owner_id && (
                  <span className="text-caption text-muted-foreground">
                    {t("connections.owner")} <span className="font-mono">{guild.owner_id}</span>
                  </span>
                )}
              </div>
              {status && <ChannelModeTable label={label} rows={editable} status={status} />}
              {other.length > 0 && (
                <StatusTable label={editable.length ? t("connections.otherChannelsIn", { name }) : label}
                  headings={[t("console.channel"), t("connections.spaceOrProject"), t("console.mode")]} compact>
                  {other.map(channel => <ChannelRow key={channel.id} name={channel.name ?? channel.id}
                    mapping={channel.project ?? guild.space} mode={t(channel.listening ? chatStates.listening : chatStates.unlisted)} />)}
                </StatusTable>
              )}
            </section>
          )})}
        </div>
      )}
    </section>
  )
}

function TelegramChats({ chats, rows, status }: { chats: TelegramDetails["chats"]; rows: ModeRow[]; status?: ModesStatus | null }) {
  const t = useT()
  const telegram = connectorBrands.telegram
  const editable = rows.filter(row => chats.some(chat => chat.space === row.space && chat.id === row.channel))
  const other = chats.filter(chat => !editable.some(row => row.space === chat.space && row.channel === chat.id))
  const label = t("connections.telegramChannels", { telegram })
  return (
    <section aria-labelledby="telegram-chats">
      <h2 id="telegram-chats" className="text-heading-md">{t("connections.channels")}</h2>
      {status && <ChannelModeTable label={label} rows={editable} status={status} />}
      {other.length > 0 && (
        <StatusTable label={editable.length ? t("connections.otherTelegramChannels", { telegram }) : label}
          headings={[t("console.channel"), t("connections.type"), t("connections.space"), t("console.mode")]} compact>
          {other.map(chat => {
            const typeKey = chat.type && Object.hasOwn(chatTypes, chat.type) ? chatTypes[chat.type] : undefined
            return <ChannelRow key={chat.id} name={chat.title ?? <span className="font-mono text-mono-sm">{chat.id}</span>}
              type={typeKey ? t(typeKey) : chat.type ? chat.type.charAt(0).toUpperCase() + chat.type.slice(1) : t("connections.unknownChatType")}
              mapping={chat.space} mode={t(chatStates[chat.listen])} />
          })}
        </StatusTable>
      )}
    </section>
  )
}

function WebhookTable({ webhooks }: { webhooks: Webhook[] }) {
  const t = useT()
  const format = useFormat()
  if (webhooks.length === 0) return <DataState kind="empty" message={t("connections.emptyWebhooks", { count: format.number(0) })} />
  return (
    <div className="max-w-full overflow-x-auto" role="region" aria-label={t("connections.webhookTable")} tabIndex={0}>
      <StatusTable label={t("connections.webhook.name")} headings={[
        t("console.name"), t("connections.direction"), t("connections.verify"), t("console.target"), t("connections.events"),
        t("connections.refused"), t("connections.lastEvent"), t("connections.secret"), t("connections.url"),
      ]} wide>
        {webhooks.map(webhook => (
          <tr key={webhook.id} className="border-b">
            <th scope="row" className={cn(cell, "min-w-28 font-medium")}>{webhook.name}</th>
            <td className={cn(cell, "whitespace-nowrap")}>{t(webhook.direction === "in" ? "connections.inbound" : "connections.outbound")}</td>
            <td className={cn(cell, "whitespace-nowrap")}>{webhook.verify}</td>
            <td className={cn(cell, "min-w-40 font-mono text-mono-sm")}>{webhook.direction === "in" ? webhook.to : webhook.address}</td>
            <td className={cn(cell, "tabular-nums")}>{format.number(webhook.events, { useGrouping: false })}</td>
            <td className={cn(cell, "tabular-nums")}>{format.number(webhook.refused, { useGrouping: false })}</td>
            <td className={cn(cell, "text-muted-foreground")}>
              {webhook.last_event_at && <time dateTime={webhook.last_event_at}>
                {format.date(webhook.last_event_at, { dateStyle: "medium", timeStyle: "short" })}
              </time>}
            </td>
            <td className={cn(cell, "whitespace-nowrap")}>{t(webhook.secret === "set" ? "connections.secretSet" : "connections.secretWaiting")}</td>
            <td className={cn(cell, "font-mono text-mono-sm text-muted-foreground")}>{webhook.direction === "in" ? webhook.url : t("connections.hiddenUrl")}</td>
          </tr>
        ))}
      </StatusTable>
    </div>
  )
}

function BotMetadata({ ids, invite }: { ids: string[]; invite?: string | null }) {
  const t = useT()
  if (!invite && ids.length === 0) return null
  const discord = connectorBrands.discord
  const openInvite = t("connections.openDiscordInvite", { discord })
  return (
    <section aria-labelledby="connection-bot" className="lg:order-last">
      <h2 id="connection-bot" className="text-heading-md">{t("connections.bot")}</h2>
      <dl className="mt-1">
        {invite && (
          <div className={identityRow}>
            <dt className="text-muted-foreground">{t("connections.inviteLink")}</dt>
            <dd className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-mono-sm" title={invite}>{invite.replace(/^https:\/\//, "")}</span>
              <CopyButton text={invite} label={t("connections.copyDiscordInvite", { discord })} />
              <Button asChild size="icon" variant="ghost" className="size-6 text-muted-foreground hover:text-foreground">
                <a href={invite} title={openInvite} aria-label={openInvite} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden />
                </a>
              </Button>
            </dd>
          </div>
        )}
        {ids.length > 0 && (
          <div className={identityRow}>
            <dt className="text-muted-foreground">{t.plural("connections.ownerIds", ids.length)}</dt>
            <dd className="space-y-1 wrap-anywhere font-mono text-mono-sm">
              {ids.map(id => <div key={id}>{id}</div>)}
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}

function ConnectionDetail({ platform }: { platform: StatusPlatform }) {
  const t = useT()
  const result = useQuery(connectionQuery(platform))
  const showModes = platform !== "webhook"
  const modes = useQuery({ ...channelModesQuery, enabled: showModes })
  const name = connectionName(platform, t)
  const data = result.data
  const botName = data?.platform === "discord" || data?.platform === "telegram" ? data.details?.bot_name : null
  const receiverIssue = data?.platform === "telegram" && data.details
    ? formatServerMessage(t, data.details.receiver_issue, data.details.receiver_issue_key, data.details.receiver_issue_args)
    : undefined
  const rows = modes.data?.spaces.filter(row => row.block === data?.block) ?? []
  const shownChannels = data?.platform === "discord" ? data.details?.guilds.flatMap(guild => guild.channels
    .filter(() => guild.space !== null).map(channel => [guild.space, channel.id]))
    : data?.platform === "telegram" ? data.details?.chats.filter(chat => chat.space !== null).map(chat => [chat.space, chat.id]) : []
  const modeRows = rows.filter(row => !shownChannels?.some(([space, id]) => row.space === space && row.channel === id))

  return (
    <>
      {result.isPending ? <DataState kind="loading" />
        : result.isError ? <DataState kind="error" message={t("connections.statusUnavailable", { name })} onRetry={() => void result.refetch()} />
        : data && (
          <>
            <header className="flex items-center gap-3">
              <LogoTile kind={platform} className="size-10" />
              <div className="min-w-0">
                {botName && <p className="wrap-anywhere text-heading-md">{botName}</p>}
                <ConnectionStatus state={data.state} label={receiverIssue} />
              </div>
            </header>
            {data.platform !== "webhook" && data.block && (
              <BotIdentityEditors key={data.block} block={data.block} platform={data.platform} />
            )}
            {data.platform === "slack" && data.details && (
              <section aria-labelledby="slack-workspaces" className="max-w-180">
                <h2 id="slack-workspaces" className="text-heading-md">{t("connections.workspaces")}</h2>
                {data.details.workspaces.length > 0 && (
                  <StatusTable label={t("connections.slackWorkspaces", { slack: connectorBrands.slack })}
                    headings={[t("connections.workspace"), t("connections.intake"), t("connections.connection")]}>
                    {data.details.workspaces.map(workspace => (
                      <tr key={workspace.name} className="border-b">
                        <td className={cell}>{workspace.name}</td>
                        <td className={`${cell} text-muted-foreground`}>{workspace.intake !== "none" && t(slackIntake[workspace.intake])}</td>
                        <td className="whitespace-nowrap py-3 align-top"><ConnectionStatus state={workspace.connected ? "connected" : "disconnected"} /></td>
                      </tr>
                    ))}
                  </StatusTable>
                )}
              </section>
            )}
            {(data.platform === "discord" || data.platform === "telegram") && data.details && (
              <div className="grid items-start gap-6 lg:grid-cols-two-one lg:gap-12">
                <BotMetadata ids={data.details.owner_ids}
                  invite={data.platform === "discord" ? data.details.invite_url : undefined} />
                {data.platform === "discord"
                  ? <DiscordServers guilds={data.details.guilds} rows={rows} status={modes.data} />
                  : <TelegramChats chats={data.details.chats} rows={rows} status={modes.data} />}
              </div>
            )}
            {data.platform === "webhook" && data.details && <WebhookTable webhooks={data.details.webhooks} />}
            {showModes && modes.isError && <DataState kind="error" message={t("connections.channelModesUnavailable")} onRetry={() => void modes.refetch()} />}
            {showModes && modes.data && modeRows.length > 0 && (
              <section aria-labelledby="connection-modes">
                <h2 id="connection-modes" className="text-heading-md">{t("connections.channelModes")}</h2>
                <ChannelModeTable key={platform} label={t("connections.channelModes")} rows={modeRows} status={modes.data} />
              </section>
            )}
            {data.platform !== "webhook" && data.block && <ChatRouting key={data.block} block={data.block} />}
          </>
        )}
    </>
  )
}

function GitHubConnection() {
  const t = useT()
  const result = useQuery(connectionQuery("github"))
  const modes = useQuery(channelModesQuery)
  return (
    <>
      <header className="flex items-center gap-3">
        <LogoTile kind="github" className="size-10" />
        <ConnectionStatus state={result.data?.state ?? (result.isPending ? "loading" : "unavailable")} />
      </header>
      {result.isError && <DataState kind="error" message={t("connections.statusUnavailable", { name: connectorBrands.github })} onRetry={() => void result.refetch()} />}
      {modes.isError && <DataState kind="error" message={t("connections.channelModesUnavailable")} onRetry={() => void modes.refetch()} />}
      {modes.data && (
        <section aria-labelledby="github-modes">
          <h2 id="github-modes" className="text-heading-md">{t("connections.channelModes")}</h2>
          <ChannelModeTable label={t("connections.channelModes")} rows={modes.data.spaces.filter(row => row.kind === "repo")} status={modes.data} />
        </section>
      )}
    </>
  )
}

export function ConnectionsPage() {
  const t = useT()
  const { platform } = useParams<{ platform: ConnectionPlatform }>()
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [platform])
  if (!isConnectionPlatform(platform)) return <DataState kind="empty" message={t("connections.unknownConnection")} />
  return (
    <div className="w-full max-w-276 space-y-6 text-body-sm md:space-y-8 md:pt-2">
      <Link to="/settings" className="hidden w-fit items-center gap-1 text-muted-foreground hover:text-foreground md:flex">
        <ChevronLeft aria-hidden className="size-4" /> {t("nav.settings")}
      </Link>
      {platform === "wechat" ? <WeChatConnection /> : platform === "imessage" ? <IMessageConnection />
        : platform === "lark" ? <LarkConnection />
        : platform === "github" ? <GitHubConnection />
        : platform === "matrix" ? <MatrixConnection />
        : <ConnectionDetail platform={platform} />}
    </div>
  )
}
