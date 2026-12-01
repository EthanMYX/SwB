import { useId } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"
import { DataState } from "@/components/data-state"
import { LogoTile } from "@/components/logo-tile"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useT } from "@/i18n"
import { sessionQuery } from "@/lib/api"
import { targetIdentity } from "@/lib/target-identity"
import { chatRoutingQuery, saveChatMain, type ChatMain, type ChatMainChange, type ChatTarget } from "@/lib/chat-routing"
import { cn } from "@/lib/utils"

function ChatTargetItem({ target }: { target: ChatTarget }) {
  const identity = targetIdentity(target)
  return (
    <DropdownMenuRadioItem value={target.slug} textValue={identity.label}>
      <LogoTile kind={identity.kind} avatarUrl={identity.avatarUrl} className="size-4.5" />
      <span className="min-w-0 truncate">{identity.label}</span>
    </DropdownMenuRadioItem>
  )
}

function AnswerRow({ name, label, main, targets, level, inherited, disabled, onChange }: {
  name: string; label: string; main: ChatMain | null; targets: ChatTarget[]
  level: "chat" | "space"; inherited: string; disabled: boolean; onChange: (target: string) => void
}) {
  const valueId = useId()
  const value = main?.level === level ? main.target : ""
  const match = main && targets.find(target => target.slug === main.target)
  const active = match ? targetIdentity(match) : null
  return (
    <div className="grid min-h-row grid-cols-connection items-center gap-3 border-b py-2.5">
      <span className={cn("min-w-0 wrap-anywhere", level === "chat" ? "ps-3" : "text-label-sm")}>{name}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" aria-label={label} aria-describedby={valueId} disabled={disabled}
            className="min-h-8 max-w-full justify-between justify-self-start gap-2 px-2 [&_svg]:size-3.5">
            {active ? <span id={valueId} className="flex min-w-0 items-center gap-2">
              <LogoTile kind={active.kind} avatarUrl={active.avatarUrl} className="size-4.5" />
              <span className="truncate">{active.label}</span>
            </span> : <span id={valueId} className="truncate">{main?.name || inherited}</span>}
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-channel-menu">
          <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
            <DropdownMenuRadioItem value="">{inherited}</DropdownMenuRadioItem>
            {targets.map(target => (
              <ChatTargetItem key={target.slug} target={target} />
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function ChatRouting({ block: blockName }: { block: string }) {
  const t = useT()
  const result = useQuery(chatRoutingQuery)
  const { data: session } = useQuery(sessionQuery)
  const client = useQueryClient()
  const csrf = session?.csrf ?? null
  const save = useMutation({
    mutationFn: (change: ChatMainChange) => saveChatMain(change, csrf),
    onSuccess: async updated => {
      await client.cancelQueries({ queryKey: chatRoutingQuery.queryKey, exact: true })
      client.setQueryData(chatRoutingQuery.queryKey, old => old && ({
        ...old, blocks: old.blocks.map(block => block.block === updated.block ? updated : block),
      }))
    },
  })
  if (result.isError && !result.data) return <DataState kind="error" message={t("chatRouting.unavailable")} onRetry={() => void result.refetch()} />
  const block = result.data?.blocks.find(entry => entry.block === blockName)
  if (!block || !result.data || block.spaces.length === 0) return null

  const direct = block.caps.direct_only
  const spaces = direct ? block.spaces.slice(0, 1) : block.spaces
  const targets = result.data.targets
  const disabled = !csrf || save.isPending

  return (
    <section aria-label={t("chatRouting.answersHere")} className={direct ? "max-w-120" : "max-w-180 space-y-4"} aria-busy={save.isPending}>
      {!direct && <h2 className="text-heading-md">{t("chatRouting.answersHere")}</h2>}
      {spaces.map(({ space, main, chats }) => (
        <div key={space}>
          <AnswerRow name={direct ? t("chatRouting.answersHere") : space}
            label={direct ? t("chatRouting.answersHere") : t("chatRouting.answersHereIn", { name: space })}
            main={main} targets={targets} level="space" inherited={t("chatRouting.defaultAgent")} disabled={disabled}
            onChange={target => save.mutate({ block: blockName, space, chat: "", target })} />
          {!direct && chats.map(({ chat, name, main }) => (
            <AnswerRow key={chat} name={name || chat} label={t("chatRouting.answersHereIn", { name: name || chat })}
              main={main} targets={targets} level="chat" inherited={t("chatRouting.spaceDefault")} disabled={disabled}
              onChange={target => save.mutate({ block: blockName, space, chat, target })} />
          ))}
        </div>
      ))}
      {save.isError && <p role="alert" className="py-2 text-destructive">{t("chatRouting.saveFailed")}</p>}
    </section>
  )
}
