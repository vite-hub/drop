import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { projectHues, projectOf, readTyped, taskSelector } from "../../shared/queue.ts"

await import("../cost/harness.mjs")
const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
const { queueTasks } = await import("../../server/utils/markdown-queue.ts")
const { mcpQueue, queueLines } = await import("../../server/mcp/format.ts")

const options = ["Merge as is", "Ask for a test first", "Close it"]

test("a typed message picks an option by its number or its whole text, and the rest is a comment", () => {
  assert.deepEqual(readTyped("2", options), { option: "2", comment: "" })
  assert.deepEqual(readTyped("2. then ping Ada", options), { option: "2", comment: "then ping Ada" })
  assert.deepEqual(readTyped("ask for a TEST first ", options), { option: "2", comment: "" })
  assert.deepEqual(readTyped("4", options), { option: null, comment: "4" })
  assert.deepEqual(readTyped("20 minutes is fine", options), { option: null, comment: "20 minutes is fine" })
  assert.deepEqual(readTyped("Merge it after lunch", options), { option: null, comment: "Merge it after lunch" })
  assert.deepEqual(readTyped("1", []), { option: null, comment: "1" })
})

test("a task's selector quotes its id so any id finds its task", () => {
  assert.equal(taskSelector('ENG-1"]'), '.drop-task[data-quiz-id="ENG-1\\"]"]')
})

const source = `::queue
:::task{#ENG-101}
### Review the \`presence\` &amp; cursor PR
The cursor list flickers.

#options
- Merge **as is**
- Ask for a test first

#context
CI is green.
:::

:::task{#reply-42}
Is there a free tier?
:::
::
`

const comment = (n, kind, selector, extra = {}) => ({
  n,
  kind,
  selector,
  page: null,
  resolved: false,
  ...extra,
})

test("queue extraction uses direct tasks of the first queue and preserves inline text", async () => {
  const markdown = `:::task{#standalone}
Not part of this queue.
:::

::queue
:::task{#first}
### Re**try** &amp; verify

#options
- Re**try** the check
:::
::

::queue
:::task{#second}
Not part of the first queue.
:::
::
`
  const { html } = await renderMarkdownCached("multi-queue.md", async () => markdown)
  assert.deepEqual(queueTasks(html), [{ id: "first", title: "Retry & verify", options: ["Retry the check"] }])
})

test("a task names the T3 thread waiting on it only with a web link", async () => {
  const markdown = `::queue
:::task{#a thread="https://app.t3.codes/threads/a"}
### Waits
:::
:::task{#b thread="javascript:alert(1)"}
### Not a link
:::
::
`
  const { html } = await renderMarkdownCached("queue-thread.md", async () => markdown)
  const tasks = queueTasks(html)
  const thread = "https://app.t3.codes/threads/a"
  assert.deepEqual(
    tasks.map((task) => task.thread),
    [thread, undefined],
  )
  const queue = mcpQueue(tasks, null, [])
  assert.equal(queue.tasks[0].thread, thread)
  assert.equal(Object.hasOwn(queue.tasks[1], "thread"), false)
  assert.ok(queueLines(queue).includes(`\n- a "Waits": not decided. Thread: <${thread}>.\n`))
})

test("an id's project is its code before the number, and each project in a queue gets its own colour", () => {
  assert.equal(projectOf("VHUB-31"), "VHUB")
  assert.equal(projectOf("ahora-0810"), undefined)
  assert.equal(projectOf("task-1"), undefined)
  const codes = ["VHUB", "DROP", "LOAD", "READ", "LIFE", "FITN", "CACT", "BLOG", "THAI", "QUIV"]
  const hues = projectHues([...codes.map((code) => `${code}-1`), "VHUB-2", "ahora-0810"])
  assert.deepEqual([...hues.keys()].sort(), [...codes].sort())
  assert.equal(new Set(hues.values()).size, codes.length)
  assert.equal(projectHues(["LOAD-1"]).get("LOAD"), projectHues(["LOAD-9", "VHUB-1"]).get("LOAD"))
})

test("projects from Handled get colours without changing the current queue palette", () => {
  const current = ["VHUB-31"]
  const before = projectHues(current)
  const after = projectHues(current, ["DROP-1", "VHUB-30"])
  assert.equal(after.get("VHUB"), before.get("VHUB"))
  assert.equal(after.get("DROP"), (before.get("VHUB") + 150) % 360)
})

test("read_drop lists each task with its decision, its comments and the notes", async () => {
  const { html } = await renderMarkdownCached("queue.md", async () => source)
  const tasks = queueTasks(html)
  assert.deepEqual(tasks, [
    { id: "ENG-101", title: "Review the presence & cursor PR", options: ["Merge as is", "Ask for a test first"] },
    { id: "reply-42", title: "Is there a free tier?", options: [] },
  ])
  const answers = [
    { id: "ENG-101", kind: "task", userAnswer: { latest: { choice: ["2"], correct: null } } },
    { id: "reply-42", kind: "task", userAnswer: { latest: { choice: [], correct: null, note: "" } } },
  ]
  const queue = mcpQueue(tasks, answers, [
    comment(3, "text", taskSelector("ENG-101")),
    comment(4, "page", ""),
    comment(5, "text", taskSelector("reply-42")),
    comment(6, "text", taskSelector("ENG-101")),
    comment(7, "text", ".typeset p"),
  ])
  assert.deepEqual(queue, {
    tasks: [
      {
        id: "ENG-101",
        title: "Review the presence & cursor PR",
        decision: { choice: "2", option: "Ask for a test first" },
        comments: [3, 6],
      },
      { id: "reply-42", title: "Is there a free tier?", decision: { choice: "open" }, comments: [5] },
    ],
    notes: [4],
  })
  const text = queueLines(queue)
  assert.match(text, /^## Queue\n/)
  assert.match(
    text,
    /\n- ENG-101 "Review the presence & cursor PR": picked option 2 "Ask for a test first"\. Comments 3, 6\.\n/,
  )
  assert.match(text, /\n- reply-42 "Is there a free tier\?": not decided\. Comments 5\.\n/)
  assert.match(text, /\nNotes: 4\.$/)
})

test("a page without a queue has no tasks", async () => {
  const { html } = await renderMarkdownCached("plain.md", async () => "# Plan\n\nNo tasks here.")
  assert.deepEqual(queueTasks(html), [])
})
