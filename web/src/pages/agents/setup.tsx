import { useQueries, useQuery } from "@tanstack/react-query"
import { Check } from "lucide-react"
import { toast } from "sonner"
import captain from "../../../../site/public/marks/captain.webp?no-inline"
import { selectCodingAgents, setupChoices } from "../../../../site/lib/setup-picker"
import { personalizeSwb, siteUrl } from "../../../../site/lib/urls"
import { isConnectionPlatform } from "@/app/navigation"
import { LogoTile } from "@/components/logo-tile"
import { appGroups } from "@/i18n/app-groups"
import { agentToolNames, type AgentTool } from "@/lib/agent-identity"
import { isObject, requestJson } from "@/lib/api"
import { connectionQuery } from "@/lib/connections"
import { useLocale, useT } from "../../i18n"
import type { Locale } from "../../i18n/locales"
import type { Agent } from "./data"

const connectionPlatforms = setupChoices.flatMap(({ id }) => isConnectionPlatform(id) ? [id] : [])
const sharedChoiceIds = new Set<string>(setupChoices.map(({ id }) => id))
const choices = [
  ...setupChoices,
  ...(Object.keys(agentToolNames) as AgentTool[])
    .filter(id => !sharedChoiceIds.has(id))
    .map(id => ({ id, mark: id, name: agentToolNames[id], prompt: id })),
]
const firstParty: string[] = ["claude-project", "claude", "claude-code", "chatgpt", "dots", "codex", "grok", "grok-bot", "antigravity-cli", "muse"]
const thirdParty: string[] = ["amp", "factory", "devin", "capy-captain", "openclaw", "conductor", "orca", "paseo", "herdr", "rex", "paradev", "happy",
  "orchestrator", "tembo", "hoplite", "agent-of-empires", "bb", "boxes", "claude-squad", "cmux", "emdash", "maestro", "monocode", "multica",
  "openchamber", "traycer"]
const groupOrder = { firstPartyAgents: firstParty, thirdPartyAgents: thirdParty, chatPlatformsEvents: connectionPlatforms }
const rank = (order: string[], id: string) => order.includes(id) ? order.indexOf(id) : order.length
const choiceGroups = appGroups.map(group => ({
  group,
  choices: choices.filter(({ id }) => group === (isConnectionPlatform(id) ? "chatPlatformsEvents" : firstParty.includes(id) ? "firstPartyAgents" : "thirdPartyAgents"))
    .sort((a, b) => rank(groupOrder[group], a.id) - rank(groupOrder[group], b.id)),
}))

function setupDocs(prompt: string, origin: string, version: string, locale: Locale) {
  const prefix = locale === "en" ? "" : `/${locale}`
  const path = prompt === "webhook" ? "blocks/webhooks" : `setup/${prompt}`
  return `${siteUrl}${prefix}/docs/v${version}/${path}#swb=${encodeURIComponent(origin)}`
}

export function AgentSetup({ agents }: { agents: Agent[] }) {
  const t = useT()
  const { locale } = useLocale()
  const setup = useQuery({
    queryKey: ["agent-setup"],
    queryFn: ({ signal }) => requestJson("/api/agents/setup",
      (value): value is { public_origin: string | null; docs_version: string; prompts: Record<string, string> } => isObject(value)
        && (value.public_origin === null || typeof value.public_origin === "string")
        && typeof value.docs_version === "string" && /^\d+\.\d+$/.test(value.docs_version)
        && isObject(value.prompts) && Object.values(value.prompts).every((prompt) => typeof prompt === "string"), { signal }),
  })
  const connections = useQueries({ queries: connectionPlatforms.map(connectionQuery) })
  const publicOrigin = setup.data?.public_origin ?? location.origin
  const registered = new Set(agents.filter(agent => agent.type !== "pending").map(agent =>
    agent.type === "captain" ? "capy-captain" : agent.type === "dot" ? "dots" :
      agent.type === "routine" && agent.logo === "claude" ? "claude-project" : agent.logo))
  for (const connection of connections) {
    if (connection.data?.state === "connected"
      && (connection.data.platform !== "webhook" || connection.data.details?.webhooks.length)) registered.add(connection.data.platform)
  }

  async function copy({ id, prompt }: (typeof choices)[number]) {
    const text = setup.data?.prompts[prompt]
    if (!text) return
    try {
      const content = prompt === "coding-agent" ? selectCodingAgents(text, [id]) : text
      await navigator.clipboard.writeText(personalizeSwb(content.trim(), publicOrigin))
      toast.success(t("agents.setup.copied"))
    } catch {
      toast.error(t("agents.setup.copyFailed"))
    }
  }

  return (
    <section className="mt-10 border-t pt-6" aria-labelledby="connect-agent">
      <h2 id="connect-agent" className="text-heading-md">{t("agents.setup.heading")}</h2>
      {choiceGroups.map(({ group, choices }) => (
        <section key={group} className="mt-4" aria-labelledby={`connect-${group}`}>
          <h3 id={`connect-${group}`} className="text-label-sm">{t(`appGroups.${group}`)}</h3>
          <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {choices.map((choice) => {
              const { id, mark, name, prompt } = choice
              const label = id === "webhook" ? t("agents.setup.webhooks") : name
              return (
                <li key={id} className="group relative border-b">
                  <button type="button" className="flex min-h-12 w-full min-w-0 items-center gap-2 py-2.5 text-start text-label-sm hover:bg-surface-sunken focus-visible:outline-2 disabled:opacity-50"
                    aria-label={t("agents.setup.copyNamed", { name: label })} disabled={!setup.data?.prompts[prompt]} onClick={() => void copy(choice)}>
                    {id === "capy-captain" ? <img src={captain} alt="" className="size-6 shrink-0 rounded-md object-cover" /> : <LogoTile kind={mark} />}
                    <span className="wrap-anywhere">{label}</span>
                    {(registered.has(id) || id === "antigravity-cli" && (registered.has("gemini-cli") || registered.has("gemini"))
                      || id === "grok-bot" && registered.has("grok-routine")) &&
                      <span className="ms-auto text-muted-foreground" title={t("agents.list.registered")}><Check aria-label={t("agents.list.registered")} role="img" className="size-4" /></span>}
                  </button>
                  <a href={setup.data && setupDocs(prompt, publicOrigin, setup.data.docs_version, locale)} aria-label={t("agents.setup.namedGuide", { name: label })}
                    className="absolute end-2 top-1/2 -translate-y-1/2 bg-background text-caption text-muted-foreground underline-offset-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:underline" target="_blank" rel="noreferrer">{t("agents.setup.guide")}</a>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </section>
  )
}
