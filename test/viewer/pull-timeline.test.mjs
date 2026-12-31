import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { pullTimeline } from "../../app/utils/pull-request.ts"

const event = (id, occurredAt, kindRaw = "committed") => ({
  id,
  kind: kindRaw === "check" ? "other" : "commit",
  kindRaw,
  summary: id,
  occurredAt,
})
const comment = (id, createdAt) => ({ id, createdAt, authorName: "Ana", authorImage: null })

test("events from the pull request, its checks and the Drop come out oldest first", () => {
  const timeline = pullTimeline(
    [
      event("review", "2026-12-03T10:00:00.000Z"),
      event("opened", "2026-12-01T10:00:00.000Z", "opened"),
      event("ci", "2026-12-02T10:00:00.000Z", "check"),
    ],
    [comment("late", Date.parse("2026-12-04T10:00:00.000Z")), comment("early", Date.parse("2026-12-01T12:00:00.000Z"))],
  )
  assert.deepEqual(
    timeline.map(({ id }) => id),
    ["github:opened", "drop:early", "github:ci", "github:review", "drop:late"],
  )
  assert.deepEqual(
    timeline.map(({ source }) => source),
    ["pull_request", "comment", "check", "pull_request", "comment"],
  )
})

test("a pull request GitHub could not read still lists the Drop's comments", () => {
  assert.deepEqual(
    pullTimeline(undefined, [comment("a", 1)]).map(({ id }) => id),
    ["drop:a"],
  )
})

test("a comment an agent wrote names the agent before the person", () => {
  const [event] = pullTimeline(undefined, [
    { ...comment("a", 1), agent: { name: "Codex", image: "/agents/codex.svg" } },
  ])
  assert.deepEqual(event.actor, { login: "Codex (Ana)", avatarUrl: "/agents/codex.svg" })
})
