import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { BURST_GAP, buildActivity, describeBurst } from "../../app/utils/activity.ts"

const MIN = 60 * 1000
const T0 = Date.UTC(2026, 10, 1, 9, 0)

const version = (n, at) => ({ title: "Plan", version: n, createdAt: at, note: null, actorName: "Agent", agent: null })
const person = (name) => ({ id: name.toLowerCase(), name })
const comment = (id, who, v, at, extra = {}) => ({
  id,
  version: v,
  authorId: person(who).id,
  authorName: who,
  createdAt: at,
  replies: [],
  resolved: false,
  resolvedAt: null,
  resolvedBy: null,
  ...extra,
})
const reply = (who, at) => ({ authorId: person(who).id, authorName: who, createdAt: at })

test("versions alone come out newest first", () => {
  const entries = buildActivity([version(1, T0), version(2, T0 + 5 * MIN)], [])
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ["version:2", "version:1"],
  )
})

test("comments by one person on one version within the gap make one burst", () => {
  const comments = [0, 10, 25, 50].map((m, i) => comment(`c${i}`, "Maxi", 4, T0 + m * MIN))
  const bursts = buildActivity([], comments)
  assert.equal(bursts.length, 1)
  assert.equal(bursts[0].count, 4)
  assert.deepEqual(bursts[0].threads, ["c0", "c1", "c2", "c3"])
  assert.equal(bursts[0].at, T0 + 50 * MIN)
  assert.equal(describeBurst(bursts[0]), "Maxi commented 4 times on v4")
})

test("a gap over thirty minutes splits the burst, exactly thirty does not", () => {
  const split = buildActivity([], [comment("a", "Maxi", 4, T0), comment("b", "Maxi", 4, T0 + BURST_GAP + 1)])
  assert.deepEqual(
    split.map((entry) => entry.count),
    [1, 1],
  )
  const joined = buildActivity([], [comment("a", "Maxi", 4, T0), comment("b", "Maxi", 4, T0 + BURST_GAP)])
  assert.equal(joined.length, 1)
  assert.equal(describeBurst(joined[0]), "Maxi commented 2 times on v4")
})

test("the gap runs between neighbours, so a long chain stays one burst", () => {
  const chain = [0, 25, 50, 75, 100].map((m, i) => comment(`c${i}`, "Maxi", 2, T0 + m * MIN))
  assert.equal(buildActivity([], chain).length, 1)
})

test("bursts are per person and per version", () => {
  const entries = buildActivity(
    [],
    [
      comment("a", "Maxi", 4, T0),
      comment("b", "Ana", 4, T0 + MIN),
      comment("c", "Maxi", 4, T0 + 2 * MIN),
      comment("d", "Maxi", 5, T0 + 3 * MIN),
    ],
  )
  const summary = entries.map((entry) => describeBurst(entry)).toSorted()
  assert.deepEqual(summary, ["Ana commented on v4", "Maxi commented 2 times on v4", "Maxi commented on v5"])
})

test("replies count toward their author's burst and name the parent thread once", () => {
  const entries = buildActivity(
    [],
    [
      comment("a", "Ana", 3, T0, { replies: [reply("Maxi", T0 + 5 * MIN), reply("Maxi", T0 + 8 * MIN)] }),
      comment("b", "Maxi", 3, T0 + 10 * MIN),
    ],
  )
  const maxi = entries.find((entry) => entry.person.name === "Maxi")
  assert.equal(maxi.count, 3)
  assert.deepEqual(maxi.threads, ["a", "b"])
  assert.equal(entries.find((entry) => entry.person.name === "Ana").count, 1)
})

test("resolutions group per person within the gap and apart from comments", () => {
  const who = person("Maxi")
  const done = (id, m) => comment(id, "Ana", 4, T0, { resolved: true, resolvedAt: T0 + m * MIN, resolvedBy: who })
  const entries = buildActivity([], [done("a", 10), done("b", 20), done("c", 120)])
  const resolved = entries.filter((entry) => entry.type === "resolved")
  assert.deepEqual(
    resolved.map((entry) => describeBurst(entry)),
    ["Maxi resolved a thread on v4", "Maxi resolved 2 threads on v4"],
  )
  assert.deepEqual(resolved[1].threads, ["a", "b"])
  assert.equal(entries.filter((entry) => entry.type === "comments").length, 1)
})

test("a resolved thread with no known resolver, or an open one, adds no resolution", () => {
  const entries = buildActivity(
    [],
    [
      comment("a", "Ana", 4, T0, { resolved: true, resolvedAt: T0 + MIN }),
      comment("b", "Ana", 4, T0 + 40 * MIN, { resolvedAt: T0 + 50 * MIN, resolvedBy: person("Maxi") }),
    ],
  )
  assert.equal(entries.filter((entry) => entry.type === "resolved").length, 0)
})

test("the timeline mixes versions, comments and resolutions newest first, a comment above its version on a tie", () => {
  const entries = buildActivity(
    [version(1, T0), version(2, T0 + 60 * MIN)],
    [
      comment("a", "Ana", 1, T0 + 10 * MIN, { resolved: true, resolvedAt: T0 + 90 * MIN, resolvedBy: person("Maxi") }),
      comment("b", "Ana", 2, T0 + 60 * MIN),
    ],
  )
  assert.deepEqual(
    entries.map((entry) => entry.type + ":" + (entry.version?.version ?? entry.version)),
    ["resolved:1", "comments:2", "version:2", "comments:1", "version:1"],
  )
})

test("an agent acting through an account is its own actor, in comments, replies and resolutions", () => {
  const claude = { name: "Claude Code", image: null, via: "Executor" }
  const entries = buildActivity(
    [],
    [
      comment("a", "Ana", 3, T0, {
        replies: [{ ...reply("Ana", T0 + 5 * MIN), agent: claude }],
        resolved: true,
        resolvedAt: T0 + 6 * MIN,
        resolvedBy: { ...person("Ana"), agent: claude },
      }),
    ],
  )
  assert.deepEqual(entries.map((entry) => describeBurst(entry)).toSorted(), [
    "Ana commented on v3",
    "Claude Code (Ana) commented on v3",
    "Claude Code (Ana) resolved a thread on v3",
  ])
  const agent = entries.find((entry) => entry.person.name === "Claude Code" && entry.type === "comments")
  const human = entries.find((entry) => entry.person.name === "Ana")
  assert.notEqual(agent.person.id, human.person.id)
})

test("a burst across threads lists every thread it touched, for comments and resolutions alike", () => {
  const who = person("Maxi")
  const entries = buildActivity(
    [],
    [
      comment("a", "Ana", 2, T0, { resolved: true, resolvedAt: T0 + 40 * MIN, resolvedBy: who }),
      comment("b", "Ana", 2, T0 + 10 * MIN, { resolved: true, resolvedAt: T0 + 50 * MIN, resolvedBy: who }),
    ],
  )
  assert.deepEqual(entries.find((entry) => entry.type === "comments").threads, ["a", "b"])
  assert.deepEqual(entries.find((entry) => entry.type === "resolved").threads, ["a", "b"])
})

test("two sessions of the same agent in one account stay separate", () => {
  const entries = buildActivity(
    [],
    ["one", "two"].map((id, i) =>
      comment(id, "Ana", 1, T0 + i, {
        agent: { name: "Codex", model: "test", thread: "claude:" + id },
      }),
    ),
  )
  assert.equal(entries.length, 2)
  assert.equal(entries[0].person.agent.thread, "claude:two")
})

test("another reader cannot infer a shared session from redacted links", () => {
  const comments = ["one", "two"].map((id) => comment(id, "Ana", 1, T0, { agent: { name: "Codex", model: "test" } }))
  const entries = buildActivity([], comments)
  assert.equal(entries.length, 2)
  assert.notEqual(entries[0].key, entries[1].key)
})

test("a long discussion keeps every reply and lists each thread once in chronological order", () => {
  const comments = Array.from({ length: 500 }, (_, i) =>
    comment(String(i), "Ana", 3, T0 + i, {
      replies: Array.from({ length: 119 }, (_, j) => reply("Ana", T0 + (j + 1) * 500 + i)),
    }),
  )
  const entries = buildActivity([], comments.toReversed())
  assert.equal(entries.length, 1)
  assert.equal(entries[0].count, 60_000)
  assert.equal(entries[0].at, T0 + 59_999)
  assert.deepEqual(
    entries[0].threads,
    comments.map(({ id }) => id),
  )
})
