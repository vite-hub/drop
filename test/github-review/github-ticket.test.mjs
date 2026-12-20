import assert from "node:assert/strict"
import { test } from "vite-plus/test"

const { migrate } = await import("../cost/harness.mjs")
const { ticketFor } = await import("../../server/utils/github-ticket.ts")

migrate()

const pull = { url: "https://github.com/acme/app/pull/12", repo: "acme/app", number: 12 }
const repo = { forge: "github", instance: "github.com", owner: "acme", name: "app" }
const issue = {
  ref: { forge: "github", instance: "github.com", repo, kind: "issue", number: "3" },
  kind: "issue",
  title: "Search loses focus",
  body: "- [x] reproduce\n- [ ] fix",
  state: "open",
  assignees: [],
  labels: [],
  url: "https://github.com/acme/app/issues/3",
  createdAt: new Date("2026-12-01T10:00:00Z"),
}

// Only what githubTickets reads from a provider: the closing references and the issue itself.
function provider(closing) {
  const asked = []
  return {
    asked,
    forge: "github",
    instance: "github.com",
    capabilities: { threads: { closingPullRequests: false } },
    threads: {
      async *closingIssues(ref) {
        asked.push(ref)
        yield* closing
      },
      get: async () => issue,
    },
  }
}

test("a pull request that closes an issue shows that issue as its ticket", async () => {
  const github = provider([issue])
  const ticket = await ticketFor(github, pull)
  assert.equal(github.asked[0].number, "12")
  assert.deepEqual(ticket.ref, { source: "github", key: "acme/app#3" })
  assert.equal(ticket.title, "Search loses focus")
  assert.deepEqual(
    ticket.checklist.map(({ text, done }) => [text, done]),
    [
      ["reproduce", true],
      ["fix", false],
    ],
  )
  assert.equal("createdAt" in ticket, false, "dates stay out of the JSON")
})

test("a pull request that closes no issue has no ticket", async () => {
  assert.equal(await ticketFor(provider([]), pull), null)
})

test("with several closing issues, the first one is the ticket", async () => {
  const other = { ...issue, ref: { ...issue.ref, number: "9" } }
  assert.equal((await ticketFor(provider([issue, other]), pull)).ref.key, "acme/app#3")
})
