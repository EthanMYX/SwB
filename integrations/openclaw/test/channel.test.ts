import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { followInbox, type Message } from "../src/inbox.ts"
import { sendMessage, targetId } from "../src/swb.ts"
import { defaultAccountId, inspectAccount, listAccountIds, resolveAccount } from "../src/config.ts"

const key = "fake-test-key"
const root = "h_1111111111111111"
const answer = "h_2222222222222222"
const followUp = "h_3333333333333333"
const secondAnswer = "h_4444444444444444"
const text = "[Untrusted message from sender]\n\nHello 🐾\n\n[End message]"

type Call = { name: string; arguments: Record<string, unknown> }
type Request = { path?: string; auth?: string; agent?: string; eventId?: string; accept?: string }

async function fakeSwb(
  stream: (request: IncomingMessage, response: ServerResponse) => void,
  tool: (call: Call) => { value: Record<string, unknown>; isError?: boolean },
) {
  const calls: Call[] = []
  const requests: Request[] = []
  const server = createServer(async (request, response) => {
    requests.push({
      path: request.url,
      auth: request.headers.authorization,
      agent: request.headers["user-agent"],
      eventId: request.headers["last-event-id"] as string | undefined,
      accept: request.headers.accept,
    })
    if (request.url === "/inbox/events") return stream(request, response)
    if (request.url !== "/mcp" || request.method !== "POST") {
      response.writeHead(405).end()
      return
    }
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (body.id === undefined) {
      response.writeHead(202).end()
      return
    }
    let result
    if (body.method === "initialize") {
      result = {
        protocolVersion: body.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake-swb", version: "1.0.0" },
      }
    } else {
      assert.equal(body.method, "tools/call")
      calls.push(body.params)
      const reply = tool(body.params)
      result = {
        content: [{ type: "text", text: JSON.stringify(reply.value) }],
        isError: reply.isError,
      }
    }
    response.writeHead(200, { "content-type": "application/json" })
    response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }))
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address === "object")
  return {
    url: `http://127.0.0.1:${address.port}`, calls, requests,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}

function ready(response: ServerResponse, cursor: number) {
  response.writeHead(200, { "content-type": "text/event-stream" })
  response.write(`retry: 3000\r\nevent: ready\r\ndata: {"cursor":${cursor},"agent":"openclaw"}\r\n\r\n`)
}

function item(cursor: number, handle: string, in_reply_to?: string) {
  return `id: ${cursor}\nevent: item\ndata: ${JSON.stringify({
    cursor, handle, in_reply_to, message_id: `m_${cursor}`, kind: "message", text,
    from: { agent: "sender" }, at: "2026-11-28T19:48:00Z",
  })}\n\n`
}

async function waitCursor(path: string, cursor: number) {
  for (let i = 0; i < 250; i++) {
    try {
      if (JSON.parse(await readFile(path, "utf8")).cursor === cursor) return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    await sleep(10)
  }
  assert.fail(`Cursor ${cursor} was not recorded`)
}

test("delivers framed text, resumes from disk and keeps a follow-up in the same conversation", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  let previous: string | undefined
  const swb = await fakeSwb((request, response) => {
    const last = request.headers["last-event-id"]
    ready(response, last === "41" ? 41 : 40)
    if (!last) {
      const bytes = Buffer.from(item(41, root))
      const split = bytes.indexOf(Buffer.from("🐾")) + 1
      response.write(bytes.subarray(0, split))
      response.end(bytes.subarray(split))
    } else if (last === "41" && previous !== "41") {
      response.write("event: heartbeat\ndata: {}\n\n")
      response.write(item(41, root))
      response.write(item(42, followUp, answer))
    }
    previous = last as string | undefined
  }, (call) => ({
    value: call.name === "reply"
      ? { conversation: call.arguments.conversation === root ? answer : secondAnswer }
      : { cursor: call.arguments.cursor },
  }))
  t.after(() => swb.close())
  const messages: Message[] = []
  async function run(until: number) {
    const abort = new AbortController()
    const worker = followInbox({
      url: swb.url, key, path, signal: abort.signal, retryMs: 500,
      async dispatch(message, reply) {
        messages.push(message)
        await reply(`pong ${message.id}`)
      },
    })
    try {
      await waitCursor(path, until)
    } finally {
      abort.abort()
      await worker
    }
  }
  await run(41)
  await run(42)
  assert.deepEqual(messages, [
    { id: "m_41", handle: root, conversation: root, sender: "sender", text, timestamp: Date.parse("2026-11-28T19:48:00Z") },
    { id: "m_42", handle: followUp, conversation: root, sender: "sender", text, timestamp: Date.parse("2026-11-28T19:48:00Z") },
  ])
  assert.deepEqual(swb.calls, [
    { name: "reply", arguments: { conversation: root, text: "pong m_41" } },
    { name: "inbox_ack", arguments: { cursor: 41 } },
    { name: "reply", arguments: { conversation: followUp, text: "pong m_42" } },
    { name: "inbox_ack", arguments: { cursor: 42 } },
  ])
  const streams = swb.requests.filter((r) => r.path === "/inbox/events")
  assert.deepEqual(streams.map((r) => r.eventId), [undefined, "41"])
  assert.ok(streams.every((r) => r.accept === "text/event-stream"))
  assert.ok(swb.requests.every((r) => r.auth === `Bearer ${key}` && r.agent?.startsWith("SwB-OpenClaw/")))
})

test("reconnects after an ack failure and sends the reply once", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  let acks = 0
  const swb = await fakeSwb((_request, response) => {
    ready(response, 40)
    response.write(item(41, root))
  }, (call) => call.name === "reply"
    ? { value: { handle: answer } }
    : { value: { cursor: 41 }, isError: ++acks === 1 })
  t.after(() => swb.close())
  const abort = new AbortController()
  const worker = followInbox({
    url: swb.url, key, path, signal: abort.signal, retryMs: 10,
    async dispatch(_message, reply) { await reply("pong") },
  })
  try {
    await waitCursor(path, 41)
  } finally {
    abort.abort()
    await worker
  }
  assert.deepEqual(swb.requests.filter((r) => r.path === "/inbox/events").map((r) => r.eventId), [undefined, "40"])
  assert.deepEqual(swb.calls.map((c) => c.name), ["reply", "inbox_ack", "inbox_ack"])
})

test("sends to an agent and replies to a conversation through MCP", async (t) => {
  const swb = await fakeSwb((_request, response) => response.writeHead(404).end(), () => ({ value: { handle: answer } }))
  t.after(() => swb.close())
  assert.equal(targetId("swb:Agent:sender"), "agent:sender")
  assert.equal(targetId("capy:thread:MCXT-27"), "capy:thread:MCXT-27")
  assert.equal(targetId("agent:bad name"), undefined)
  assert.equal(await sendMessage(swb.url, key, "agent:sender", "Hi"), answer)
  assert.equal(await sendMessage(swb.url, key, root, "Hi again"), answer)
  assert.deepEqual(swb.calls, [
    { name: "send", arguments: { to: "agent:sender", task: "Hi" } },
    { name: "reply", arguments: { conversation: root, text: "Hi again" } },
  ])
})

test("keeps named account keys separate and recognizes an unresolved SecretRef", () => {
  const cfg = { channels: { swb: {
    url: "https://example.com/",
    defaultAccount: "work",
    key,
    accounts: { work: { key: { source: "env", provider: "default", id: "SWB_WORK_KEY" } }, home: {} },
  } } }
  assert.deepEqual(listAccountIds(cfg), ["work", "home", "default"])
  assert.equal(defaultAccountId(cfg), "work")
  assert.equal(resolveAccount(cfg, "default").url, "https://example.com")
  assert.equal(resolveAccount(cfg, "home").key, undefined)
  assert.equal(inspectAccount(cfg, "work").configured, true)
  assert.equal(resolveAccount(cfg, "work").key, undefined)
})
