import assert from "node:assert/strict"
import { H3Event } from "h3"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, objects, queries, reset, sql, state, who } from "../cost/harness.mjs"
const { recordAnswer } = await import("../../server/utils/answers.ts")
const { cachedMarkdown } = await import("../../server/utils/markdown-cache.ts")
const { default: historyHandler } = await import("../../server/api/drops/[id]/queue-history.get.ts")
const { default: answersPost } = await import("../../server/api/drops/[id]/answers.post.ts")

migrate()
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM drop_queue_tasks; DELETE FROM drop_queue_scans")
  if (sql.prepare("SELECT 1 FROM sqlite_master WHERE name = 'drop_answers'").get()) sql.exec("DELETE FROM drop_answers")
})

const task = (id, title) => `:::task{#${id}}\n### ${title}\n\n#options\n- Merge\n- Close\n:::\n`
const queue = (...tasks) => `::queue\n${tasks.join("\n")}::\n`
const write = (key, markdown) => objects.set(key, { body: new Blob([markdown]), uploadedAt: new Date() })

function history(id, query = "") {
  const event = new H3Event(new Request(`https://drop.example/api/drops/${id}/queue-history${query}`))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return historyHandler(event)
}

test("a task that left the queue stays listed with the last version it was in and the reader's decision", async () => {
  insertDrop("q", { version: 3, created_at: 30, share: "private" })
  insertVersion("q", 1, { created_at: 10 })
  insertVersion("q", 2, { created_at: 20 })
  write("q-v1.md", queue(task("DROP-0", "Old title"), task("DROP-1", "Rename the queue")))
  write("q-v2.md", queue(task("DROP-0", "Pick the views"), task("DROP-2", "Backlog folder")))
  write("q.md", queue(task("DROP-2", "Backlog folder")))
  state.who = who
  await recordAnswer("q", "owner", { id: "DROP-1", kind: "task", choice: ["2"], correct: null, note: "later" })

  const { tasks } = await history("q")
  assert.deepEqual(tasks, [
    {
      id: "DROP-0",
      title: "Pick the views",
      options: ["Merge", "Close"],
      version: 2,
      handledAt: 30,
      answer: null,
    },
    {
      id: "DROP-1",
      title: "Rename the queue",
      options: ["Merge", "Close"],
      version: 1,
      handledAt: 20,
      answer: { choice: ["2"], correct: null, note: "later", pickedLabel: null },
    },
  ])

  write("q-v3.md", queue(task("DROP-2", "Backlog folder")))
  sql.prepare("UPDATE drops SET version = 4, created_at = 40, blob_key = 'q-v4.md' WHERE id = 'q'").run()
  insertVersion("q", 3, { created_at: 30 })
  write("q-v4.md", queue(task("DROP-0", "Pick the views again")))
  const again = await history("q")
  assert.deepEqual(
    again.tasks.map(({ id, version }) => ({ id, version })),
    [
      { id: "DROP-2", version: 3 },
      { id: "DROP-1", version: 1 },
    ],
  )
})

test("a decision stores the picked label from the answered revision, not the last appearance", async () => {
  insertDrop("changed", { version: 3 })
  insertVersion("changed", 1)
  insertVersion("changed", 2)
  write("changed-v1.md", queue(task("A", "Old")))
  write("changed-v2.md", queue(task("A", "New").replace("Merge", "Retry")))
  write("changed.md", queue())
  state.who = who
  const post = (version, sequence, choice) => {
    const event = new H3Event(
      new Request(`https://drop.example/api/drops/changed/answers?v=${version}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: "A",
          kind: "task",
          correct: null,
          choice,
          order: { session: "0a51eeb3-3024-4b2d-93b0-bffe93ea34dd", sequence, issuedAt: 1 },
        }),
      }),
    )
    event.context.log = { set() {}, error() {} }
    event.context.params = { id: "changed" }
    return answersPost(event)
  }
  assert.equal((await post(1, 2, ["1"])).applied, true)
  assert.equal((await post(2, 1, ["1"])).applied, false)
  const {
    tasks: [removed],
  } = await history("changed")
  assert.equal(removed.version, 2)
  assert.equal(removed.options[0], "Retry")
  assert.equal(removed.answer.pickedLabel, "Merge")
})

test("large histories stay within the write budget, finish indexing, and page all removed tasks", async () => {
  insertDrop("large", { version: 17, share: "public" })
  const ids = Array.from({ length: 1000 }, (_, index) => `task-${String(index).padStart(4, "0")}`)
  const html = `<div data-drop-queue>${ids.map((id) => `<article class="drop-task" data-quiz-id="${id}"></article>`).join("")}</div>`
  for (let version = 1; version <= 16; version++) {
    insertVersion("large", version)
    await cachedMarkdown(
      `large-v${version}.md`,
      async () => "",
      async () => ({ title: "Queue", html }),
    )
  }
  write("large.md", queue())
  let page
  for (const cursor of [7, 14, 17]) {
    const start = queries.length
    page = await history("large", "?version=17")
    assert.ok(queries.length - start <= 505)
    assert.equal(sql.prepare("SELECT version FROM drop_queue_scans WHERE drop_id = 'large'").get().version, cursor)
    assert.equal(page.scanning, cursor !== 17)
    if (page.scanning) assert.equal(page.tasks, undefined)
  }
  const all = [...page.tasks]
  while (page.nextOffset !== null) {
    page = await history("large", `?version=17&offset=${page.nextOffset}`)
    all.push(...page.tasks)
  }
  assert.deepEqual(
    all.map(({ id }) => id),
    ids,
  )
  assert.ok(all.every(({ version }) => version === 16))
  await assert.rejects(history("large", "?version=16&offset=200"), (error) => error.status === 409)
})

test("someone who can't see the drop gets a 404, and a stranger sees no one's decisions", async () => {
  insertDrop("p", { version: 2, share: "private" })
  insertVersion("p", 1)
  write("p-v1.md", queue(task("A-0", "Gone")))
  write("p.md", queue())
  state.who = null
  await assert.rejects(history("p"), (error) => error.status === 404)

  insertDrop("open", { version: 2, share: "public" })
  insertVersion("open", 1)
  write("open-v1.md", queue(task("A-0", "Gone")))
  write("open.md", queue())
  await recordAnswer("open", "owner", { id: "A-0", kind: "task", choice: ["1"], correct: null })
  const { tasks } = await history("open")
  assert.deepEqual(
    tasks.map(({ id, answer }) => ({ id, answer })),
    [{ id: "A-0", answer: null }],
  )
})
