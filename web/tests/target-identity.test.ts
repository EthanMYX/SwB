import assert from "node:assert/strict"
import test from "node:test"
import { targetIdentity } from "../src/lib/target-identity.js"

const row = (kind: string, id: string, name: string, extra: Record<string, string | null> = {}) => ({ kind, id, name, block: kind, ...extra })

test("each console target kind gets its app mark", () => {
  const marks = [
    [row("routine", "claude-context", "Claude: Penn Course MCPs", { agent: "claude", claude_project: "Penn Course MCPs" }), "claude"],
    [row("routine", "claude", "claude (Claude routine)", { agent: "claude" }), "claude"],
    [row("routine", "nightly", "Grok Bot: nightly", { agent: "grok" }), "grok-bot"],
    [row("captain", "jam_CONTEXTOR", "Contextor", { console_avatar_url: "/avatars/captain-contextor.png" }), "captain"],
    [row("agent", "codex", "Codex"), "codex"],
    [row("agent", "claude-code", "Claude Code"), "claude-code"],
    [row("session", "s1", "Fix the build", { agent: "orca", harness: "orca" }), "orca"],
    [row("dot", "team-dot", "Team dot"), "dot"],
  ] as const
  for (const [target, mark] of marks) assert.equal(targetIdentity(target).kind, mark, target.id)
})

test("captains use the Capy Captain mark instead of their avatar", () => {
  assert.equal(targetIdentity(row("captain", "jam_X", "PiRA", { console_avatar_url: "/avatars/pira.png" })).avatarUrl, undefined)
})

test("routines are named by their Claude Project, else by the routine name", () => {
  assert.equal(targetIdentity(row("routine", "claude-hci", "Claude: HCI Research", { agent: "claude", claude_project: "HCI Research" })).label, "HCI Research")
  assert.equal(targetIdentity(row("routine", "claude", "claude (Claude routine)", { agent: "claude" })).label, "claude")
})
