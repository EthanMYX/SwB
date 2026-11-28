import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { dirname } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { authHeaders, handleId, mcpClient, resultHandle } from "./swb.ts"

type State = {
  agent?: string
  cursor?: number
  handled?: number
  roots: Record<string, string>
}

export type Message = {
  id: string
  handle: string
  conversation: string
  sender: string
  text: string
  timestamp?: number
}

type Frame = { event: string; id?: string; data: string }

async function* frames(body: ReadableStream<Uint8Array>): AsyncGenerator<Frame> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let event = "message"
  let id: string | undefined
  let data: string[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      let end: number
      while ((end = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, end).replace(/\r$/, "")
        buffer = buffer.slice(end + 1)
        if (!line) {
          if (data.length) yield { event, id, data: data.join("\n") }
          event = "message"
          id = undefined
          data = []
          continue
        }
        const split = line.indexOf(":")
        const name = split === -1 ? line : line.slice(0, split)
        const value = split === -1 ? "" : line.slice(split + 1).replace(/^ /, "")
        if (name === "event") event = value
        if (name === "id") id = value
        if (name === "data") data.push(value)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function cursor(value: unknown): number | undefined {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined
}

export function toMessage(item: Record<string, unknown>, roots: Record<string, string>): Message | undefined {
  const handle = handleId(item.handle)
  const sender = (item.from as { agent?: unknown } | undefined)?.agent
  const text = item.text
  if (!handle || typeof sender !== "string" || !sender || typeof text !== "string" || !text.trim()) return
  const parent = handleId(item.in_reply_to)
  const conversation = handleId(item.conversation) ?? (parent && (roots[parent] ?? parent)) ?? handle
  const timestamp = typeof item.at === "string" ? Date.parse(item.at) : NaN
  return {
    id: typeof item.message_id === "string" ? item.message_id : `swb-${item.cursor}`,
    handle,
    conversation,
    sender,
    text,
    timestamp: Number.isFinite(timestamp) ? timestamp : undefined,
  }
}

async function loadState(path: string): Promise<State> {
  try {
    const state = JSON.parse(await readFile(path, "utf8")) as State
    return { ...state, cursor: cursor(state.cursor), roots: state.roots ?? {} }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    return { roots: {} }
  }
}

async function saveState(path: string, state: State) {
  const temp = `${path}.${randomUUID()}`
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  try {
    await writeFile(temp, JSON.stringify(state), { mode: 0o600 })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}

export async function followInbox({
  url, key, path, signal, dispatch, onConnection, retryMs = 1_000,
}: {
  url: string
  key: string
  path: string
  signal: AbortSignal
  dispatch: (message: Message, reply: (text: string) => Promise<string | undefined>) => Promise<void>
  onConnection?: (connected: boolean) => void
  retryMs?: number
}): Promise<void> {
  let state = await loadState(path)
  const commit = async (next: State) => {
    await saveState(path, next)
    state = next
  }
  let delay = retryMs
  while (!signal.aborted) {
    const stream = new AbortController()
    const streamSignal = AbortSignal.any([signal, stream.signal])
    const mcp = mcpClient(url, key, signal)
    let timer: ReturnType<typeof setTimeout> | undefined
    const expectFrame = () => {
      clearTimeout(timer)
      timer = setTimeout(() => stream.abort(), 45_000)
    }
    try {
      expectFrame()
      const response = await fetch(`${url}/inbox/events`, {
        headers: {
          ...authHeaders(key),
          Accept: "text/event-stream",
          ...(state.cursor !== undefined ? { "Last-Event-ID": String(state.cursor) } : {}),
        },
        redirect: "error",
        signal: streamSignal,
      })
      if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
        throw new Error("SwB inbox stream is unavailable.")
      }
      let ready = false
      for await (const frame of frames(response.body)) {
        expectFrame()
        if (frame.event === "ready") {
          const data = JSON.parse(frame.data)
          const head = cursor(data.cursor)
          if (typeof data.agent !== "string" || head === undefined) throw new Error("SwB sent an invalid ready frame.")
          if (state.agent !== undefined && state.agent !== data.agent) {
            await commit({ roots: {} })
            break
          }
          if (state.cursor === undefined) await commit({ agent: data.agent, cursor: head, roots: {} })
          ready = true
          onConnection?.(true)
          continue
        }
        if (!ready || frame.event !== "item") continue
        clearTimeout(timer)
        const item = JSON.parse(frame.data) as Record<string, unknown>
        const next = cursor(frame.id ?? item.cursor)
        if (next === undefined || next < 1 || next !== item.cursor) throw new Error("SwB sent an invalid inbox cursor.")
        if (next > (state.cursor ?? 0)) {
          const message = toMessage(item, state.roots)
          if (message && state.handled !== next) {
            await dispatch(message, async (text) => {
              if (state.handled === next) return
              const result = await mcp.call("reply", { conversation: message.handle, text })
              const sent = resultHandle(result)
              const roots = { ...state.roots }
              if (sent && sent !== message.conversation) roots[sent] = message.conversation
              if (message.handle !== message.conversation) roots[message.handle] = message.conversation
              await commit({ ...state, handled: next, roots })
              return sent
            })
          }
          if (state.handled !== next) {
            const roots = { ...state.roots }
            if (message && message.handle !== message.conversation) roots[message.handle] = message.conversation
            await commit({ ...state, handled: next, roots })
          }
          await mcp.call("inbox_ack", { cursor: next })
          await commit({ agent: state.agent, cursor: next, roots: state.roots })
          delay = retryMs
        }
        expectFrame()
      }
    } catch {
      if (signal.aborted) break
    } finally {
      clearTimeout(timer)
      stream.abort()
      await mcp.close()
      onConnection?.(false)
    }
    await sleep(delay, undefined, { signal }).catch(() => {})
    delay = Math.min(delay * 2, 60_000)
  }
}
