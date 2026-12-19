import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: threadPost } = await import("../../server/api/drops/[id]/github-thread.post.ts")
const { authRequest } = await import("../../server/utils/logs.ts")
const { saveGrant } = await import("../../server/utils/github-review.ts")

migrate()

const PR = "https://github.com/acme/app/pull/12"
const mona = { login: "mona", id: 7, avatar_url: "https://avatars.example/mona", html_url: "https://github.com/mona" }
const hubot = {
  login: "hubot",
  id: 8,
  avatar_url: "https://avatars.example/hubot",
  html_url: "https://github.com/hubot",
}

const THREADS = {
  data: {
    repository: {
      pullRequest: {
        reviewThreads: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: "PRRT_1",
              isResolved: true,
              isOutdated: false,
              path: "src/app.ts",
              line: 14,
              startLine: null,
              diffSide: "RIGHT",
              comments: {
                nodes: [
                  {
                    databaseId: 100,
                    body: "Rename this",
                    author: { __typename: "User", login: "hubot", databaseId: 8, avatarUrl: hubot.avatar_url },
                    path: "src/app.ts",
                    line: 14,
                    replyTo: null,
                    createdAt: "2026-12-01T12:00:00Z",
                    url: `${PR}#discussion_r100`,
                  },
                  {
                    databaseId: 101,
                    body: "Done",
                    author: { __typename: "User", login: "mona", databaseId: 7, avatarUrl: mona.avatar_url },
                    path: "src/app.ts",
                    line: 14,
                    replyTo: { databaseId: 100 },
                    createdAt: "2026-12-01T12:30:00Z",
                    url: `${PR}#discussion_r101`,
                  },
                ],
              },
            },
          ],
        },
      },
    },
  },
}

beforeEach(() => {
  reset()
  sql.exec("DELETE FROM account")
  state.githubClientId = "Iv1.client"
  state.githubClientSecret = "client-secret"
  state.who = { ...who, role: "admin" }
})

afterEach(() => vi.unstubAllGlobals())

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
  vi.stubGlobal("fetch", async (input, init) => {
    const req = new Request(input, init)
    const { pathname } = new URL(req.url)
    assert.equal(req.headers.get("authorization"), "Bearer gho_person")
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

function post(change, id = "doc") {
  const event = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/github-thread`, {
      method: "POST",
      body: JSON.stringify({ change }),
      headers: { "content-type": "application/json" },
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return authRequest.run(event, () => threadPost(event))
}

const connect = () =>
  saveGrant(new H3Event(new Request("https://drop.example/")), "owner", {
    token: "gho_person",
    expiresAt: undefined,
    refreshToken: undefined,
    refreshTokenExpiresAt: undefined,
    login: "owner",
    id: 42,
  })

async function linked() {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  await connect()
}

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
