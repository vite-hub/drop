import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { insertDrop } from "../cost/harness.mjs"
import { PR, THREADS, connect, linked, mona, runDropRoute, setupGitHubReview, stubGitHub } from "./harness.mjs"

const { default: threadPost } = await import("../../server/api/drops/[id]/github-thread.post.ts")

setupGitHubReview()

const reply = (id, body) => ({
  id,
  body,
  user: mona,
  path: "src/app.ts",
  line: 14,
  in_reply_to_id: 100,
  created_at: "2026-12-02T10:00:00Z",
  html_url: `${PR}#discussion_r${id}`,
})

/** Answers GitHub's thread list, and records what the route wrote. */
function github() {
  const writes = []
  stubGitHub(async (req, { pathname }) => {
    const text = await req.text()
    if (pathname === "/graphql" && !text.includes("mutation")) return Response.json(THREADS)
    writes.push([req.method, pathname, text])
    if (pathname === "/graphql")
      return Response.json({
        data: { thread: { thread: { id: "PRRT_1", isResolved: !text.includes("unresolve") } } },
      })
    if (pathname.endsWith("/replies")) return Response.json(reply(300, JSON.parse(text).body))
    if (pathname.endsWith("/issues/12/comments"))
      return Response.json({ ...reply(400, JSON.parse(text).body), user: mona })
    return new Response("Not Found", { status: 404 })
  })
  return writes
}

const post = (change, id = "doc") =>
  runDropRoute(threadPost, "github-thread", id, {
    method: "POST",
    body: JSON.stringify({ change }),
    headers: { "content-type": "application/json" },
  })

test("a reply to a conversation on a line is posted under its first comment through the reader's GitHub connection", async () => {
  await linked()
  const writes = github()
  const posted = await post({ action: "reply", thread: "PRRT_1", body: "Fixed in the next push" })
  assert.deepEqual(posted, { id: "github:300" })
  assert.deepEqual(
    writes.map(([method, path, body]) => [method, path, JSON.parse(body).body]),
    [["POST", "/repos/acme/app/pulls/12/comments/100/replies", "Fixed in the next push"]],
  )
})

test("a reply to a comment on the pull request itself posts a new comment on it", async () => {
  await linked()
  const writes = github()
  assert.deepEqual(await post({ action: "reply", body: "Thanks" }), { id: "github:400" })
  assert.deepEqual(
    writes.map(([method, path]) => [method, path]),
    [["POST", "/repos/acme/app/issues/12/comments"]],
  )
})

test("resolving and reopening a conversation asks GitHub to change that thread", async () => {
  await linked()
  const writes = github()
  assert.deepEqual(await post({ action: "resolve", thread: "PRRT_1" }), { id: "github:PRRT_1" })
  assert.deepEqual(await post({ action: "reopen", thread: "PRRT_1" }), { id: "github:PRRT_1" })
  assert.equal(writes.length, 2)
  assert.match(writes[0][2], /resolveReviewThread/)
  assert.match(writes[1][2], /unresolveReviewThread/)
  assert.match(writes[1][2], /PRRT_1/)
})

test("a conversation that is not on the linked pull request is refused before GitHub changes anything", async () => {
  await linked()
  const writes = github()
  await assert.rejects(post({ action: "resolve", thread: "PRRT_elsewhere" }), { status: 404 })
  assert.deepEqual(writes, [])
})

test("a reader who has not connected GitHub is asked to connect it", async () => {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  github()
  await assert.rejects(post({ action: "reply", thread: "PRRT_1", body: "Hi" }), { status: 409 })
})

test("a drop that links no pull request has nothing to reply to", async () => {
  insertDrop("doc")
  await connect()
  github()
  await assert.rejects(post({ action: "resolve", thread: "PRRT_1" }), { status: 404 })
})
