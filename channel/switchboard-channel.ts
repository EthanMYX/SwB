#!/usr/bin/env bun
// SwB channel for Claude Code (research preview): pushes Capy's replies to SwB delegations
// into the open Claude Code session. It reads the SwB inbox over SSE (GET /inbox/events) and turns each
// item into a notifications/claude/channel event. Events arrive only while the session is open; items that
// came in meanwhile are delivered on the next start, from the cursor saved in ~/.claude/channels/switchboard/.
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { version } from "./package.json"

const log = (msg: string) => process.stderr.write(`[switchboard-channel] ${msg}\n`)
const userAgent = `SwB/${version} (channel)`
class FeedError extends Error {}

const mcp = new Server(
  { name: "swb", title: "SwB", version },
  {
    capabilities: { experimental: { "claude/channel": {} } },
    instructions:
      "Events from the SwB channel are Capy's reports on work delegated through SwB (capy_delegate). " +
      "kind is reply (progress or an answer), ask (Capy needs the owner), status, error, or final (the delegation finished). " +
      "Read them and tell the owner what changed. To answer Capy, use the SwB MCP server's capy_reply tool with the thread_id. " +
      "This channel delivers events to Claude Code.",
  },
)
const initialized = new Promise<void>((resolve) => { mcp.oninitialized = resolve })

type CursorRead = { kind: "missing" | "invalid" } | { kind: "saved"; cursor: string }

function asCursor(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value)
  return typeof value === "string" && /^(?:0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n
    ? value
    : null
}

function readCursor(file: string): CursorRead {
  try {
    const cursor = asCursor(readFileSync(file, "utf8").trim())
    return cursor === null ? { kind: "invalid" } : { kind: "saved", cursor }
  } catch (e) {
    return { kind: (e as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "invalid" }
  }
}

function namespace(url: string, agent: string): string {
  return createHash("sha256").update(JSON.stringify([new URL(url).href.replace(/\/+$/, ""), agent])).digest("hex")
}

export function cursorPath(stateDir: string, url: string, agent: string): string {
  return join(stateDir, `cursor-${namespace(url, agent)}`)
}

function saveCursor(file: string, v: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomUUID()}.tmp`
  try {
    writeFileSync(tmp, v + "\n", { mode: 0o600, flag: "wx", flush: true })
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

function legacyPath(stateDir: string): string | undefined {
  if (existsSync(stateDir) && readdirSync(stateDir).some((name) => name.startsWith("cursor-"))) return
  const current = join(stateDir, "cursor")
  if (existsSync(current)) return current
  if (stateDir === process.env.CLAUDE_PLUGIN_DATA && basename(stateDir) === "swb-swb") {
    return join(dirname(stateDir), "switchboard-switchboard", "cursor")
  }
}

type Item = { cursor: number; handle: string; owner: string; kind: string; text?: string; thread_id?: string; status?: string; pull_requests?: string[] }

export function toEvent(item: Item, eventId = String(item.cursor)): { content: string; meta: Record<string, string> } {
  const prs = item.pull_requests?.length ? "\n\nPull requests:\n" + item.pull_requests.map((u) => "- " + u).join("\n") : ""
  const body = item.text ?? (item.status ? `Thread status: ${item.status}` : "")
  const meta: Record<string, string> = { kind: item.kind, handle: item.handle, agent: item.owner, cursor: String(item.cursor), event_id: eventId }
  if (item.thread_id) meta.thread_id = item.thread_id
  if (item.status) meta.status = item.status
  return { content: body + prs, meta }
}

export async function* sseFrames(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; id?: string; data: string }> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ""
  let event = "message"
  let id: string | undefined
  let data: string[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buf += value
      let nl: number
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "")
        buf = buf.slice(nl + 1)
        if (line === "") {
          if (data.length) yield { event, id, data: data.join("\n") }
          event = "message"
          id = undefined
          data = []
        } else if (!line.startsWith(":")) {
          const i = line.indexOf(":")
          const name = i < 0 ? line : line.slice(0, i)
          const val = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "")
          if (name === "event") event = val
          else if (name === "data") data.push(val)
          else if (name === "id") id = val
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function feed(url: string, key: string, agent: string, cursor?: string): Promise<ReadableStream<Uint8Array>> {
  const q = new URLSearchParams()
  if (agent) q.set("agent", agent)
  if (cursor !== undefined) q.set("after", cursor)
  const res = await fetch(`${url}/inbox/events?${q}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "text/event-stream", "User-Agent": userAgent },
  })
  if (!res.ok || !res.body) {
    await res.body?.cancel()
    if (res.status === 401) throw new FeedError("SwB rejected the channel key (401)")
    throw new FeedError(`SwB answered ${res.status}`)
  }
  return res.body
}

async function bootstrap(url: string, key: string, agent: string): Promise<{ agent: string; head: string; unread: string | null }> {
  for await (const frame of sseFrames(await feed(url, key, agent))) {
    if (frame.event !== "ready") throw new FeedError("SwB sent an invalid channel greeting")
    const ready = JSON.parse(frame.data)
    const head = asCursor(ready.cursor)
    const unread = asCursor(ready.unread_cursor)
    if (head === null || typeof ready.agent !== "string" || !ready.agent || (agent && agent !== ready.agent)) {
      throw new FeedError("SwB sent an invalid channel greeting")
    }
    return { agent: ready.agent, head, unread: unread !== null && BigInt(unread) <= BigInt(head) ? unread : null }
  }
  throw new FeedError("SwB closed the channel before its greeting")
}

async function follow(url: string, key: string, agent: string, stateDir: string): Promise<never> {
  let cursor: string | undefined
  let warned = false
  let writeWarned = false
  let headOnly = false
  let delay = 1000
  function archive(file: string): void {
    if (!warned) {
      log("The channel checkpoint is unreadable. Starting from the server head.")
      warned = true
    }
    renameSync(file, `${file}.corrupt-${randomUUID()}`)
  }
  for (;;) {
    try {
      const discovered = agent ? undefined : await bootstrap(url, key, agent)
      agent = discovered?.agent ?? agent
      const file = cursorPath(stateDir, url, agent)
      const saved = readCursor(file)
      if (saved.kind === "saved") {
        if (cursor === undefined || BigInt(saved.cursor) > BigInt(cursor)) cursor = saved.cursor
      } else if (saved.kind === "invalid" || cursor === undefined || headOnly) {
        const legacy = saved.kind === "missing" && !headOnly ? legacyPath(stateDir) : undefined
        const old = legacy ? readCursor(legacy) : undefined
        const damaged = saved.kind === "invalid" ? file : old?.kind === "invalid" ? legacy : undefined
        if (damaged) {
          headOnly = true
          archive(damaged)
        }
        if (legacy && old?.kind === "saved") {
          saveCursor(file, old.cursor)
          renameSync(legacy, `${legacy}.migrated`)
          cursor = old.cursor
        } else {
          const ready = discovered ?? await bootstrap(url, key, agent)
          cursor = headOnly ? ready.head : ready.unread ?? ready.head
          saveCursor(file, cursor)
          headOnly = false
        }
      }
      if (cursor !== undefined) {
        const stream = await feed(url, key, agent, cursor)
        const identity = namespace(url, agent)
        log("Connected to SwB")
        for await (const f of sseFrames(stream)) {
          if (f.event === "heartbeat") delay = 1000
          if (f.event !== "item") continue
          const item = JSON.parse(f.data) as Item
          const id = asCursor(f.id ?? item.cursor)
          if (id === null || item.owner !== agent) throw new FeedError("SwB sent an invalid channel item")
          if (BigInt(id) <= BigInt(cursor)) continue
          await initialized
          await mcp.notification({ method: "notifications/claude/channel", params: toEvent(item, `${identity}:${id}`) })
          cursor = id
          delay = 1000
          try {
            const durable = readCursor(file)
            if (durable.kind === "invalid") break
            if (durable.kind !== "saved" || BigInt(durable.cursor) < BigInt(id)) saveCursor(file, id)
            writeWarned = false
          } catch {
            if (!writeWarned) log("Could not save the channel checkpoint. Keeping it in memory.")
            writeWarned = true
          }
        }
        log("stream closed; reconnecting")
      }
    } catch (e) {
      log(`${e instanceof FeedError ? e.message : "SwB stream unavailable"}; retrying in ${Math.round(delay / 1000)}s`)
    }
    await new Promise((r) => setTimeout(r, delay))
    delay = Math.min(delay * 2, 60_000)
  }
}

if (import.meta.main) {
  const readEnv = (suffix: string) => {
    const name = `SWB_${suffix}`
    const value = process.env[name]
    if (value !== undefined) return value
    const legacy = `SWITCHBOARD_${suffix}`
    const old = process.env[legacy]
    if (old !== undefined) log(`Use ${name} in place of ${legacy}.`)
    return old
  }
  const url = (readEnv("URL") ?? "").trim().replace(/\/+$/, "")
  const key = readEnv("KEY")
  const agent = readEnv("AGENT") ?? ""
  const stateDir = readEnv("CHANNEL_STATE") ?? join(homedir(), ".claude", "channels", "switchboard")
  if (!url) {
    log("Set SWB_URL to the base URL of your SwB server")
    process.exit(1)
  }
  if (!key) {
    log("Set SWB_KEY to the value of SWB_KEY_CHANNEL from the server's .env")
    process.exit(1)
  }
  await mcp.connect(new StdioServerTransport())
  void follow(url, key, agent, stateDir)
}
