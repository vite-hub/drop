import assert from "node:assert/strict"
import { computed, ref } from "vue"
import { test } from "vite-plus/test"
import { canOnGitHub, githubPlace, githubThread } from "../../shared/github-threads.ts"
import { mergeComments } from "../../app/utils/merge-comments.ts"

const subject = { kind: "drop", id: "doc" }
const person = { authorId: "github:8", authorName: "hubot", authorImage: null }
const line = {
  source: "github",
  id: "github:PRRT_1",
  kind: "text",
  body: "Rename this",
  createdAt: 2,
  resolved: false,
  path: "src/app.ts",
  line: 14,
  replies: [
    { id: "github:101", body: "Done", authorId: "github:7", authorName: "mona", authorImage: null, createdAt: 3 },
  ],
  ...person,
}
const note = {
  source: "github",
  id: "github:200",
  kind: "page",
  body: "Looks close",
  createdAt: 4,
  resolved: true,
  replies: [],
  ...person,
}
const dropThread = (id, status) => ({ ...githubThread({ ...line, id }, subject), id, status, n: 1 })

function setup() {
  const calls = []
  const comments = ref([line, note])
  const github = {
    comments,
    threads: computed(() => comments.value.map((comment) => githubThread(comment, subject))),
    reply: async (...args) => (calls.push(["github reply", ...args]), githubThread(line, subject)),
    resolve: async (...args) => (calls.push(["github resolve", ...args]), githubThread(line, subject)),
  }
  const own = ref([dropThread("d1", "open"), dropThread("d2", "resolved")])
  const state = {
    threads: own,
    counts: computed(() => ({ open: 0, resolved: 0 })),
    reply: async (...args) => (calls.push(["drop reply", ...args]), dropThread("d1", "open")),
    resolve: async (...args) => (calls.push(["drop resolve", ...args]), dropThread("d1", "resolved")),
    reopen: async (...args) => (calls.push(["drop reopen", ...args]), dropThread("d1", "open")),
  }
  const active = ref(["github", "drop"])
  return { calls, active, merged: mergeComments(state, own, github, active) }
}

test("the list holds the pull request's threads and Drop's own, and counts both", () => {
  const { merged } = setup()
  assert.deepEqual(
    merged.threads.value.map(({ id, status }) => [id, status]),
    [
      ["d1", "open"],
      ["d2", "resolved"],
      ["github:PRRT_1", "open"],
      ["github:200", "resolved"],
    ],
  )
  assert.deepEqual(merged.counts.value, { open: 2, resolved: 2 })
  const thread = merged.threads.value.find(({ id }) => id === "github:PRRT_1")
  assert.deepEqual(
    thread.messages.map(({ body }) => body),
    ["Rename this", "Done"],
  )
})

test("each source chip hides its own threads", () => {
  const { merged, active } = setup()
  active.value = ["drop"]
  assert.deepEqual(
    merged.threads.value.map(({ id }) => id),
    ["d1", "d2"],
  )
  assert.deepEqual(merged.counts.value, { open: 1, resolved: 1 })
  active.value = ["github"]
  assert.deepEqual(
    merged.threads.value.map(({ id }) => id),
    ["github:PRRT_1", "github:200"],
  )
  active.value = []
  assert.deepEqual(merged.threads.value, [])
})

test("a reply or a resolve goes to GitHub for its threads and to Drop for the rest", async () => {
  const { merged, calls } = setup()
  await merged.reply("github:PRRT_1", "Fixed", ["m"], [], [])
  await merged.resolve("github:PRRT_1")
  await merged.reopen("github:PRRT_1")
  await merged.reply("d1", "Thanks", [], [], [])
  await merged.resolve("d1")
  assert.deepEqual(calls, [
    ["github reply", "github:PRRT_1", "Fixed"],
    ["github resolve", "github:PRRT_1", true],
    ["github resolve", "github:PRRT_1", false],
    ["drop reply", "d1", "Thanks", [], [], []],
    ["drop resolve", "d1"],
  ])
})

test("a reader who can comment replies to GitHub threads and resolves the ones on a line", () => {
  assert.equal(canOnGitHub("reply", line, true), true)
  assert.equal(canOnGitHub("resolve", line, true), true)
  assert.equal(canOnGitHub("resolve", note, true), false)
  assert.equal(canOnGitHub("reply", line, false), false)
  assert.equal(canOnGitHub("edit", line, true), false)
  assert.equal(canOnGitHub("delete", line, true), false)
})

test("a GitHub thread names its place and carries no number", () => {
  assert.equal(githubPlace(line), "src/app.ts:14")
  assert.equal(githubPlace({ ...line, startLine: 10 }), "src/app.ts:10-14")
  assert.equal(githubPlace(note), "Pull request")
  assert.equal(githubThread(line, subject).n, 0)
})
