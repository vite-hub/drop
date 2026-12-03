import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { createSSRApp, h } from "vue"
import { renderToString } from "vue/server-renderer"
import { CommentRow } from "../../app/lib/comment-row.ts"

const max = { id: "max", name: "Max", image: "https://example.com/max.png" }
const ana = { id: "ana", name: "Ana", image: "https://example.com/ana.png" }
const claude = { id: "Claude Code", name: "Claude Code", image: "/agents/claude.svg" }
const message = (author, at, actor) => ({
  id: `m${at}`,
  threadId: "t",
  body: "Hi",
  author,
  ...(actor ? { actor } : {}),
  mentions: [],
  attachments: [],
  createdAt: at,
})
const thread = (...replies) => ({
  id: "t",
  n: 35,
  scope: "drop:d",
  subject: { kind: "drop", id: "d" },
  anchor: { kind: "page" },
  status: "open",
  author: max,
  messages: [message(max, 1), ...replies.map(([author, actor], index) => message(author, index + 2, actor))],
  createdAt: 1,
  updatedAt: 1,
})
const render = (value) => renderToString(createSSRApp(() => h(CommentRow, { thread: value, text: "Gmail" })))
const repliers = (html) =>
  html.match(/<span data-comment-repliers[^]*?reply|<span data-comment-repliers[^]*?replies/)?.[0]

test("a thread nobody answered shows only its author, as before", async () => {
  const html = await render(thread())
  assert.doesNotMatch(html, /data-comment-repliers/)
  assert.doesNotMatch(html, /repl(y|ies)/)
  assert.equal(html.match(/data-slot="avatar-stack-item"/g).length, 1)
})

test("a person's reply shows their face beside the count, and the row's name says who", async () => {
  const html = await render(thread([ana]))
  assert.match(repliers(html), /src="https:\/\/example.com\/ana.png"/)
  assert.match(html, /1 reply<span class="sr-only"> from Ana<\/span>/)
})

test("an agent's reply shows its tool's logo and name, not the person it acts for", async () => {
  const html = await render(thread([max, claude]))
  assert.match(repliers(html), /src="\/agents\/claude.svg"/)
  assert.doesNotMatch(repliers(html), /max.png/)
  assert.match(html, /from Claude Code<\/span>/)
})

test("the author answering their own thread adds no face", async () => {
  const html = await render(thread([max]))
  assert.match(html, /1 reply/)
  assert.doesNotMatch(html, /data-comment-repliers[^>]*>[^]*?avatar-stack-item/)
})

test("more repliers than fit collapse into +N, latest first, and the name lists them all", async () => {
  const people = ["Bea", "Cy", "Di", "Ed"].map((name) => [{ id: name, name }])
  const html = await render(thread([ana], ...people, [ana]))
  const stack = repliers(html)
  assert.equal(stack.match(/data-slot="avatar-stack-item"/g).length, 2)
  assert.match(stack, /title="Ana">AN|title="Ana"><img/)
  assert.match(stack, /data-slot="avatar-stack-count"[^>]*>\+/)
  assert.match(html, /6 replies<span class="sr-only"> from Ana, Ed, Di, Cy, and Bea<\/span>/)
})
