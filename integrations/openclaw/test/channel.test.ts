import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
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
  model?: (response: ServerResponse) => void,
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
    if (model && request.url === "/v1/chat/completions" && request.method === "POST") {
      request.resume()
      return model(response)
    }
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

function item(cursor: number, handle: string, in_reply_to?: string, sender = "sender") {
  return `id: ${cursor}\nevent: item\ndata: ${JSON.stringify({
    cursor, handle, in_reply_to, message_id: `m_${cursor}`, kind: "message", text,
    from: { agent: sender }, at: "2026-11-28T19:48:00Z",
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
  let turns = 0
  const worker = followInbox({
    url: swb.url, key, path, signal: abort.signal, retryMs: 10,
    async dispatch(_message, reply) {
      turns++
      await reply("pong")
    },
  })
  try {
    await waitCursor(path, 41)
  } finally {
    abort.abort()
    await worker
  }
  assert.deepEqual(swb.requests.filter((r) => r.path === "/inbox/events").map((r) => r.eventId), [undefined, "40"])
  assert.equal(turns, 1)
  assert.deepEqual(swb.calls.map((c) => c.name), ["reply", "inbox_ack", "inbox_ack"])
})

test("restarts with a staged reply and retries delivery instead of running the turn", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  let sends = 0
  const swb = await fakeSwb((_request, response) => {
    ready(response, 40)
    response.write(item(41, root))
  }, (call) => call.name === "reply"
    ? { value: ++sends === 1 ? { delivered: false } : { handle: answer } }
    : { value: { cursor: 41 } })
  t.after(() => swb.close())
  const first = new AbortController()
  let turns = 0
  const retries: string[] = []
  const dispatch = async (_message: Message, reply: (text: string) => Promise<string | undefined>) => {
    turns++
    await reply("first result").catch(() => {})
  }
  await followInbox({
    url: swb.url, key, path, signal: first.signal, dispatch,
    onFailure(stage, kind) {
      retries.push(`${stage}:${kind}`)
      first.abort()
    },
  })
  const saved = JSON.parse(await readFile(path, "utf8"))
  assert.equal(saved.cursor, 40)
  assert.deepEqual(saved.pending, { cursor: 41, text: "first result", failures: 1 })
  assert.deepEqual(retries, ["reply:operation"])

  const second = new AbortController()
  const worker = followInbox({ url: swb.url, key, path, signal: second.signal, dispatch })
  try {
    await waitCursor(path, 41)
  } finally {
    second.abort()
    await worker
  }
  assert.equal(turns, 1)
  assert.deepEqual(swb.calls, [
    { name: "reply", arguments: { conversation: root, text: "first result" } },
    { name: "reply", arguments: { conversation: root, text: "first result" } },
    { name: "inbox_ack", arguments: { cursor: 41 } },
  ])
})

test("drops a poison item after five attempts across restarts and handles the next frame", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  const swb = await fakeSwb((_request, response) => {
    ready(response, 40)
    response.write(item(41, root))
    response.write(item(42, followUp))
  }, (call) => ({ value: { cursor: call.arguments.cursor } }))
  t.after(() => swb.close())
  const dropped: Array<[number, string]> = []
  const handled: string[] = []
  const dispatch = async (message: Message) => {
    if (message.handle === root) throw new Error("fixture turn failure")
    handled.push(message.id)
  }
  const first = new AbortController()
  await followInbox({
    url: swb.url, key, path, signal: first.signal, dispatch,
    onFailure() { first.abort() },
  })
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).pending, { cursor: 41, failures: 1 })

  const second = new AbortController()
  let retries = 0
  const worker = followInbox({
    url: swb.url, key, path, signal: second.signal, dispatch, retryMs: 5,
    onFailure() { retries++ },
    onDrop(cursor, id) { dropped.push([cursor, id]) },
  })
  try {
    await waitCursor(path, 42)
  } finally {
    second.abort()
    await worker
  }
  assert.equal(retries, 4)
  assert.deepEqual(dropped, [[41, "msg_41"]])
  assert.deepEqual(handled, ["m_42"])
  assert.deepEqual(swb.calls.map((call) => call.arguments.cursor), [41, 42])
})

test("shares a durable retry limit for failed turns and acknowledgments", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  const swb = await fakeSwb((_request, response) => {
    ready(response, 40)
    response.write(item(41, root))
    response.write(item(42, followUp))
  }, (call) => ({ value: { cursor: call.arguments.cursor }, isError: call.arguments.cursor === 41 }))
  t.after(() => swb.close())
  const handled: string[] = []
  let failTurn = true
  const dispatch = async (message: Message) => { handled.push(message.id) }
  const turn = async (message: Message) => {
    if (failTurn) {
      failTurn = false
      throw new Error("fixture turn failure")
    }
    await dispatch(message)
  }
  const first = new AbortController()
  await followInbox({
    url: swb.url, key, path, signal: first.signal, dispatch: turn, retryMs: 5,
    onFailure(stage) { if (stage === "acknowledgment") first.abort() },
  })
  const saved = JSON.parse(await readFile(path, "utf8"))
  assert.equal(saved.handled, 41)
  assert.equal(saved.cursor, 40)
  assert.deepEqual(saved.pending, { cursor: 41, failures: 2 })

  const second = new AbortController()
  const dropped: Array<[number, string]> = []
  const worker = followInbox({
    url: swb.url, key, path, signal: second.signal, dispatch, retryMs: 5,
    onDrop(cursor, id) { dropped.push([cursor, id]) },
  })
  try {
    await waitCursor(path, 42)
  } finally {
    second.abort()
    await worker
  }
  assert.deepEqual(handled, ["m_41", "m_42"])
  assert.deepEqual(dropped, [[41, "msg_41"]])
  assert.deepEqual(swb.calls.map((call) => call.arguments.cursor), [41, 41, 41, 41, 42])
})

test("handles bare CR and split CRLF and keeps the newest root handles", { timeout: 10_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, "cursor.json")
  const handles = Array.from({ length: 1_001 }, (_, i) => `h_${i.toString(16).padStart(16, "0")}`)
  const roots = Object.fromEntries(handles.map((handle) => [handle, root]))
  await writeFile(path, JSON.stringify({ agent: "openclaw", cursor: 40, roots }))
  const swb = await fakeSwb((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" })
    response.write('event: ready\r')
    setTimeout(() => {
      response.write('\ndata: {"cursor":40,"agent":"openclaw"}\r\r')
      response.write(item(41, followUp, handles.at(-1)).replaceAll("\n", "\r"))
    }, 20)
  }, (call) => ({
    value: call.name === "reply" ? { handle: answer } : { cursor: call.arguments.cursor },
  }))
  t.after(() => swb.close())
  const abort = new AbortController()
  const seen: string[] = []
  const worker = followInbox({
    url: swb.url, key, path, signal: abort.signal,
    async dispatch(message, reply) {
      seen.push(message.conversation)
      await reply("pong")
    },
  })
  try {
    await waitCursor(path, 41)
  } finally {
    abort.abort()
    await worker
  }
  const stored = JSON.parse(await readFile(path, "utf8")).roots
  assert.deepEqual(seen, [root])
  assert.equal(Object.keys(stored).length, 1_000)
  assert.equal(stored[handles[2]], undefined)
  assert.equal(stored[handles[3]], root)
  assert.equal(stored[followUp], root)
  assert.equal(stored[answer], root)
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

test("uses SWB_KEY for an empty default credential and keeps named account keys separate", (t) => {
  const previous = process.env.SWB_KEY
  process.env.SWB_KEY = key
  t.after(() => {
    if (previous === undefined) delete process.env.SWB_KEY
    else process.env.SWB_KEY = previous
  })
  const ref = { source: "env", provider: "default", id: "SWB_ALTERNATE_KEY" }
  const cfg = { channels: { swb: { url: "https://example.com", key: "", accounts: { work: { key: ref } } } } }
  assert.ok(listAccountIds(cfg).includes("default"))
  assert.equal(resolveAccount(cfg, "default").key, key)
  assert.equal(inspectAccount(cfg, "default").configured, true)
  assert.equal(resolveAccount(cfg, "work").key, undefined)
  assert.equal(resolveAccount({ channels: { swb: { ...cfg.channels.swb, key: ref } } }, "default").key, key)
})

test("keeps the open default explicit and applies per-account sender settings", () => {
  const cfg = { channels: { swb: {
    allowFrom: [" Sender ", "*"],
    accounts: { work: { allowFrom: ["colleague"] }, open: { dmPolicy: "open" }, closed: { dmPolicy: "disabled" } },
  } } }
  const access = (id: string) => {
    const { dmPolicy, allowFrom } = resolveAccount(cfg, id)
    return { dmPolicy, allowFrom }
  }
  assert.deepEqual(access("default"), { dmPolicy: "allowlist", allowFrom: ["sender"] })
  assert.deepEqual(access("work"), { dmPolicy: "allowlist", allowFrom: ["colleague"] })
  assert.deepEqual(access("open"), { dmPolicy: "open", allowFrom: ["*"] })
  assert.equal(access("closed").dmPolicy, "disabled")
  assert.deepEqual(resolveAccount({}, "default").allowFrom, ["*"])
  assert.equal(resolveAccount({}, "default").dmPolicy, "open")
  assert.equal(resolveAccount({ channels: { swb: { ...cfg.channels.swb, dmPolicy: "open" } } }, "work").dmPolicy, "allowlist")
})

test("uses HTTPS for public hosts and allows HTTP for private, shared and loopback addresses", () => {
  const url = (value: string) => resolveAccount({ channels: { swb: { url: value } } }).url
  assert.equal(url("https://example.com/"), "https://example.com")
  assert.equal(url("http://localhost:1234/"), "http://localhost:1234")
  assert.equal(url("http://127.0.0.1/"), "http://127.0.0.1")
  assert.equal(url("http://[::1]/"), "http://[::1]")
  assert.equal(url("http://10.1.1.1"), "http://10.1.1.1")
  assert.equal(url("http://172.31.1.1"), "http://172.31.1.1")
  assert.equal(url("http://192.168.1.1"), "http://192.168.1.1")
  assert.equal(url("http://100.64.0.1"), "http://100.64.0.1")
  assert.equal(url("http://100.127.255.255"), "http://100.127.255.255")
  assert.equal(url("http://example.com"), undefined)
  assert.equal(url("http://172.32.0.1"), undefined)
  assert.equal(url("http://100.63.255.255"), undefined)
  assert.equal(url("http://100.128.0.1"), undefined)
  assert.equal(url("http://127.0.0.1.example.com"), undefined)
  assert.equal(url("https://user@example.com"), undefined)
})

async function exerciseGateway(t: TestContext, fallback: boolean) {
  const dir = await mkdtemp(join(tmpdir(), "swb-openclaw-gateway-"))
  const config = join(dir, "openclaw.json")
  const logFile = join(dir, "gateway.log")
  let modelCalls = 0
  const swb = await fakeSwb((request, response) => {
    if (request.headers.authorization !== `Bearer ${key}`) {
      response.writeHead(401).end()
      return
    }
    ready(response, 40)
    response.write(item(41, root, undefined, "unlisted"))
    response.write(item(42, followUp))
  }, (call) => ({
    value: call.name === "reply" ? { handle: answer } : { cursor: call.arguments.cursor },
  }), (response) => {
    modelCalls++
    const chunk = { id: "chatcmpl-test", object: "chat.completion.chunk", created: 1, model: "fixture" }
    response.writeHead(200, { "content-type": "text/event-stream" })
    response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: "assistant", content: "Gateway fixture reply" }, finish_reason: null }] })}\n\n`)
    response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`)
    response.end("data: [DONE]\n\n")
  })
  const reservation = createServer().listen(0, "127.0.0.1")
  await once(reservation, "listening")
  const listener = reservation.address()
  assert.ok(listener && typeof listener === "object")
  await new Promise<void>((resolve) => reservation.close(() => resolve()))
  const port = listener.port
  const pluginDir = fileURLToPath(new URL("../", import.meta.url))
  await writeFile(config, JSON.stringify({
    logging: { file: logFile, level: "info" },
    gateway: { mode: "local", port, auth: { mode: "none" }, controlUi: { enabled: false } },
    agents: {
      defaults: {
        model: { primary: "fixture/fixture" }, workspace: join(dir, "workspace"),
        skipBootstrap: true,
      },
    },
    models: {
      catalogRefresh: { enabled: false },
      providers: {
        fixture: {
          baseUrl: `${swb.url}/v1`, api: "openai-completions", apiKey: "fixture-model-key",
          models: [{ id: "fixture", name: "Fixture", contextWindow: 32_000, maxTokens: 1_024 }],
        },
      },
    },
    plugins: { allow: ["swb", "openai"], load: { paths: [pluginDir] }, entries: { swb: { enabled: true } } },
    update: { checkOnStart: false },
    discovery: { mdns: { mode: "off" } },
    channels: { swb: {
      enabled: true,
      url: swb.url,
      key: { source: "env", provider: "default", id: "SWB_GATEWAY_FIXTURE_KEY" },
      allowFrom: ["sender"],
    } },
  }), { mode: 0o600 })
  const gateway = spawn(process.execPath, [join(pluginDir, "node_modules/openclaw/openclaw.mjs"), "gateway", "run"], {
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      TMPDIR: dir,
      OPENCLAW_STATE_DIR: dir,
      OPENCLAW_CONFIG_PATH: config,
      SWB_GATEWAY_FIXTURE_KEY: fallback ? " " : key,
      ...(fallback ? { SWB_KEY: key } : {}),
    },
    stdio: "ignore",
  })
  const exited = once(gateway, "exit")
  t.after(async () => {
    swb.close()
    if (gateway.exitCode === null && gateway.signalCode === null) {
      gateway.kill("SIGTERM")
      await Promise.race([exited, sleep(2_000, undefined, { ref: false })])
      if (gateway.exitCode === null && gateway.signalCode === null) gateway.kill("SIGKILL")
    }
    await exited
    await rm(dir, { recursive: true, force: true })
  })
  for (let i = 0; i < 900 && !swb.calls.some((call) => call.arguments.cursor === 42); i++) {
    assert.equal(gateway.exitCode, null, "OpenClaw gateway exited before acknowledging the inbox")
    await sleep(100)
  }
  const streams = swb.requests.filter((request) => request.path === "/inbox/events")
  assert.ok(streams.some((request) => request.auth === `Bearer ${key}`), "Gateway did not resolve the channel SecretRef")
  assert.equal(modelCalls, 1)
  assert.deepEqual(swb.calls, [
    { name: "inbox_ack", arguments: { cursor: 41 } },
    { name: "reply", arguments: { conversation: followUp, text: "Gateway fixture reply" } },
    { name: "inbox_ack", arguments: { cursor: 42 } },
  ])
  const gatewayOutput = await readFile(logFile, "utf8")
  const drops = gatewayOutput.split("\n").filter((line) =>
    line.includes("SwB skipped an inbox item from a sender outside the allowlist."))
  assert.equal(drops.length, 1, "Gateway should log one generic allowlist drop")
}

test("OpenClaw loads the plugin, resolves its SecretRef and dispatches only an allowed sender", { timeout: 105_000 },
  (t) => exerciseGateway(t, false))

test("OpenClaw falls back to SWB_KEY when the SecretRef names an empty environment variable", { timeout: 105_000 },
  (t) => exerciseGateway(t, true))
