import assert from "node:assert/strict"
import { H3Event, toResponse } from "vite-hub/server"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"

const { default: commentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: reviewPost } = await import("../../server/api/drops/[id]/github-review.post.ts")
const { default: connectGet } = await import("../../server/api/github-review/connect.get.ts")
const { default: callbackGet } = await import("../../server/api/github-review/callback.get.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { authRequest } = await import("../../server/utils/logs.ts")
const { githubReviewOf, lastReviewAt, pullRequestFor, reviewBody, reviewFailure, saveGrant } =
  await import("../../server/utils/github-review.ts")
const { previewPull, previewPullsProblem } = await import("../../shared/review.ts")
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: updateTool } = await import("../../server/mcp/tools/update_drop.ts")

migrate()

const PR = "https://github.com/acme/app/pull/12"
const OTHER_PR = "https://github.com/acme/app/pull/13"

beforeEach(() => {
  reset()
  sql.exec("DELETE FROM account")
  state.githubClientId = "Iv1.client"
  state.githubClientSecret = "client-secret"
  state.who = who
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function request(path, { method = "GET", body, params = {} } = {}) {
  const event = new H3Event(
    new Request(`https://drop.example${path}`, {
      method,
      headers: body ? { "content-type": "application/json", origin: "https://drop.example" } : {},
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = params
  return event
}
const within = (handler, event) => authRequest.run(event, () => handler(event))
const comment = (id, body, selector = "") =>
  within(
    commentsPost,
    request(`/api/drops/${id}/comments`, {
      method: "POST",
      body: selector
        ? { kind: "area", selector, ox: 0, oy: 0, ow: 10, oh: 10, body }
        : { kind: "page", selector, ox: 0, oy: 0, body },
      params: { id },
    }),
  )
const review = (id, body) =>
  within(
    reviewPost,
    request(`/api/drops/${id}/github-review`, {
      method: "POST",
      body: { target: { repo: "acme/app", number: 12 }, ...body },
      params: { id },
    }),
  )

const connect = () =>
  saveGrant(request("/"), "owner", {
    token: "gho_person",
    expiresAt: undefined,
    refreshToken: undefined,
    refreshTokenExpiresAt: undefined,
    login: "owner",
    id: 42,
  })

function reviewHistory() {
  const history = []
  vi.stubGlobal("fetch", async (_url, init = {}) => {
    if (init.method !== "POST") return Response.json(history)
    history.push({ user: { id: 42 }, submitted_at: new Date().toISOString(), body: JSON.parse(init.body).body })
    return Response.json({ html_url: `${PR}#pullrequestreview-${history.length}` })
  })
  return history
}

test("a drop's pull request is the first one in its resources, before its folder's link", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null })
  insertDrop("pr-link", { kind: "link", parent_id: "folder", blob_key: null, site_url: PR })
  insertDrop("doc", {
    parent_id: "folder",
    resources: JSON.stringify([{ url: "https://example.com" }, { url: "https://github.com/acme/app/pull/7" }]),
  })
  const pull = await pullRequestFor(await findDrop("doc"), who)
  assert.deepEqual(
    { repo: pull.repo, number: pull.number, url: pull.url },
    { repo: "acme/app", number: 7, url: "https://github.com/acme/app/pull/7" },
  )
  assert.equal(pull.folderId, undefined)
})

test("with no pull request in its resources, a drop takes the one its nearest folder links", async () => {
  insertDrop("outer", { kind: "folder", blob_key: null })
  insertDrop("outer-link", {
    kind: "link",
    parent_id: "outer",
    blob_key: null,
    site_url: "https://github.com/acme/app/pull/1",
  })
  insertDrop("inner", { kind: "folder", parent_id: "outer", blob_key: null })
  insertDrop("site-link", { kind: "link", parent_id: "inner", blob_key: null, site_url: "https://example.com" })
  insertDrop("inner-link", { kind: "link", parent_id: "inner", blob_key: null, site_url: PR })
  insertDrop("doc", { parent_id: "inner" })
  const pull = await pullRequestFor(await findDrop("doc"), who)
  assert.equal(pull.url, PR)
  assert.equal(pull.folderId, "inner")
  insertDrop("loose", {})
  assert.equal(await pullRequestFor(await findDrop("loose"), who), null)
})

test("the folder fallback selects only links readable by the reviewer", async () => {
  const reviewer = { ...who, userId: "reviewer" }
  insertDrop("folder", { kind: "folder", blob_key: null, visibility: "private" })
  insertDrop("private-link", {
    kind: "link",
    parent_id: "folder",
    blob_key: null,
    site_url: OTHER_PR,
    visibility: "private",
  })
  insertDrop("shared-link", { kind: "link", parent_id: "folder", blob_key: null, site_url: PR, created_at: 2 })
  insertDrop("doc", { parent_id: "folder" })
  const drop = await findDrop("doc")
  assert.equal((await pullRequestFor(drop, reviewer))?.url, PR)
  assert.equal((await pullRequestFor(drop, who))?.url, OTHER_PR)
})

test("the last review is the latest one by that GitHub user", () => {
  const reviews = [
    { user: { id: 1 }, submitted_at: "2026-12-01T10:00:00Z" },
    { user: { id: 2 }, submitted_at: "2026-12-03T10:00:00Z" },
    { user: { id: 1 }, submitted_at: "2026-12-02T10:00:00Z" },
    { user: { id: 1 }, submitted_at: null },
    { user: null, submitted_at: "2026-12-04T10:00:00Z" },
  ]
  assert.equal(lastReviewAt(reviews, 1), Date.parse("2026-12-02T10:00:00Z"))
  assert.equal(lastReviewAt(reviews, 3), 0)
})

test("the review body holds the message, then each drop's comments with links to them and their screenshots", () => {
  const body = reviewBody("  Looks good, two nits.  ", [
    {
      title: "Plan [v2]",
      url: "https://drop.example/d/abc/plan",
      comments: [
        {
          n: 1,
          url: "https://drop.example/d/abc/plan?comment=1",
          text: ["Rename this.\nIt reads oddly."],
          screenshots: [],
        },
        {
          n: 3,
          url: "https://drop.example/d/abc/plan?comment=3",
          text: ["Too tight", "Also here"],
          screenshots: ["https://drop.example/api/comments/files/s1"],
        },
      ],
    },
  ])
  assert.equal(
    body,
    [
      "Looks good, two nits.",
      "",
      "### Comments in Drop",
      "",
      "#### [Plan v2](https://drop.example/d/abc/plan)",
      "",
      "> Rename this.",
      "> It reads oddly.",
      "",
      "[comment 1](https://drop.example/d/abc/plan?comment=1)",
      "",
      "> Too tight",
      ">",
      "> Also here",
      "",
      "[comment 3](https://drop.example/d/abc/plan?comment=3) · [screenshot in Drop](https://drop.example/api/comments/files/s1)",
    ].join("\n"),
  )
  assert.equal(reviewBody("", []), "")
})

test("GitHub refusing an author's own approval says they can only comment", () => {
  const error = reviewFailure(422, "Unprocessable Entity: Can not approve your own pull request")
  assert.equal(error.status, 422)
  assert.match(error.statusText, /only lets you comment/)
  assert.match(
    reviewFailure(422, "Can not request changes on your own pull request").statusText,
    /only lets you comment/,
  )
  assert.equal(reviewFailure(500, "Server Error").status, 502)
})

test("with the GitHub client unset, the routes answer 404", async () => {
  state.githubClientId = undefined
  state.githubClientSecret = undefined
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  for (const call of [
    () => review("doc", { event: "COMMENT", message: "hi" }),
    () => within(connectGet, request("/api/github-review/connect?drop=doc")),
    () => within(callbackGet, request("/api/github-review/callback?code=x&state=y")),
  ])
    await assert.rejects(call, (error) => error.status === 404)
})

test("a GitHub user grant from the callback can submit a review", async () => {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  const start = await within(connectGet, request("/api/github-review/connect?drop=doc"))
  const url = new URL(start.headers.get("location"))
  assert.equal(url.searchParams.get("client_id"), state.githubClientId)
  const callback = new URL(url.searchParams.get("redirect_uri"))
  callback.searchParams.set("state", url.searchParams.get("state"))
  callback.searchParams.set("code", "one-use-code")
  vi.stubGlobal("fetch", async (input, init) => {
    const req = new Request(input, init)
    if (new URL(req.url).pathname === "/login/oauth/access_token") {
      assert.equal((await req.formData()).get("code"), "one-use-code")
      return Response.json({ access_token: "gho_person" })
    }
    assert.equal(req.headers.get("authorization"), "Bearer gho_person")
    return Response.json({ login: "owner", id: 42 })
  })
  const done = await within(callbackGet, request(callback.pathname + callback.search))
  assert.equal(done.status, 302)
  const history = reviewHistory()
  await review("doc", { event: "APPROVE" })
  assert.equal(history.length, 1)
})

test("a review sends the comments written since that person's last review on the pull request", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  insertDrop("doc", { title: "Plan", slug: "plan", resources: JSON.stringify([{ url: PR }]) })
  await saveGrant(request("/"), "owner", {
    token: "gho_person",
    expiresAt: undefined,
    refreshToken: undefined,
    refreshTokenExpiresAt: undefined,
    login: "owner",
    id: 42,
  })
  vi.setSystemTime(Date.parse("2026-12-01T10:00:00Z"))
  await comment("doc", "Already reviewed")
  vi.setSystemTime(Date.parse("2026-12-03T10:00:00Z"))
  await comment("doc", "New since then")
  const posted = []
  vi.stubGlobal("fetch", async (url, init = {}) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer gho_person")
    if (!init.method || init.method === "GET")
      return Response.json([
        { user: { id: 42 }, submitted_at: "2026-12-02T10:00:00Z" },
        { user: { id: 7 }, submitted_at: "2026-12-03T11:00:00Z" },
      ])
    posted.push({ url, body: JSON.parse(init.body) })
    return Response.json({ html_url: `${PR}#pullrequestreview-1` })
  })
  const sent = await review("doc", { event: "APPROVE", message: "Ship it" })
  assert.deepEqual(sent, { url: `${PR}#pullrequestreview-1`, comments: 1 })
  assert.equal(posted.length, 1)
  assert.equal(posted[0].url, "https://api.github.com/repos/acme/app/pulls/12/reviews")
  assert.equal(posted[0].body.event, "APPROVE")
  assert.match(posted[0].body.body, /^Ship it\n/)
  assert.match(posted[0].body.body, /> New since then/)
  assert.doesNotMatch(posted[0].body.body, /Already reviewed/)
  assert.match(posted[0].body.body, /\[comment 2\]\(https:\/\/drop\.example\/d\/[^/]+\/plan\?comment=2\)/)
})

test("without a connected GitHub account, sending asks to connect", async () => {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  await assert.rejects(
    () => review("doc", { event: "COMMENT", message: "hi" }),
    (error) => error.status === 409 && error.data.connect === true,
  )
})

test("through a folder's link, the review holds the comments on every drop in that folder, by drop", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null })
  insertDrop("pr-link", { kind: "link", parent_id: "folder", blob_key: null, site_url: PR })
  insertDrop("first", { title: "First", slug: "first", parent_id: "folder" })
  insertDrop("second", { title: "Second", slug: "second", parent_id: "folder" })
  insertDrop("same", { parent_id: "folder", resources: JSON.stringify([{ url: PR.replace("acme", "Acme") }]) })
  insertDrop("other", { parent_id: "folder", resources: JSON.stringify([{ url: OTHER_PR }]) })
  await connect()
  await comment("first", "On the first")
  await comment("second", "On the second")
  await comment("same", "Explicitly on the same PR")
  await comment("other", "Only for the other PR")
  const history = reviewHistory()
  const sent = await review("first", { event: "COMMENT" })
  assert.equal(sent.comments, 3)
  const [{ body }] = history
  assert.match(body, /#### \[First\][^]*> On the first/)
  assert.match(body, /#### \[Second\][^]*> On the second/)
  assert.match(body, /> Explicitly on the same PR/)
  assert.doesNotMatch(body, /Only for the other PR/)
})

test("a changed folder PR rejects a stale verdict without calling GitHub", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null })
  insertDrop("pr-link", { kind: "link", parent_id: "folder", blob_key: null, site_url: OTHER_PR })
  insertDrop("doc", { parent_id: "folder" })
  await connect()
  const fetch = vi.fn(async () => Response.json([]))
  vi.stubGlobal("fetch", fetch)
  await assert.rejects(
    () => review("doc", { event: "APPROVE" }),
    (error) => error.status === 409 && error.data.targetChanged === true,
  )
  assert.equal(fetch.mock.calls.length, 0)
})

test("Drop reviews skip sent feedback without skipping older unsent feedback on another drop", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  insertDrop("first", { resources: JSON.stringify([{ url: PR }]) })
  insertDrop("second", { resources: JSON.stringify([{ url: PR }]) })
  await connect()
  await comment("first", "First drop only")
  await comment("second", "Second drop only")
  vi.setSystemTime(Date.now() + 1000)
  const history = reviewHistory()
  assert.equal((await review("first", { event: "COMMENT" })).comments, 1)
  assert.equal((await review("second", { event: "COMMENT" })).comments, 1)
  assert.equal((await review("first", { event: "APPROVE" })).comments, 0)
  assert.match(history[0].body, /> First drop only/)
  assert.doesNotMatch(history[0].body, /Second drop only/)
  assert.match(history[1].body, /> Second drop only/)
})

test("a captured site comment links to its screenshot drop without an uploaded attachment", async () => {
  insertDrop("site", {
    kind: "site",
    blob_key: null,
    site_url: "https://example.com",
    resources: JSON.stringify([{ url: PR }]),
  })
  insertDrop("shot", { kind: "image", parent_id: "site", slug: "capture", blob_key: "capture.png" })
  await connect()
  await comment("shot", "About the capture")
  const history = reviewHistory()
  assert.equal((await review("site", { event: "COMMENT" })).comments, 1)
  assert.match(history[0].body, /\[screenshot in Drop\]\(https:\/\/drop\.example\/d\/shot\/capture\)/)
})

const pullBlock = (href) => `::pull{title="Page the drops list" href="${href}"}
\`\`\`\`diff
diff --git a/server/api/drops.get.ts b/server/api/drops.get.ts
--- a/server/api/drops.get.ts
+++ b/server/api/drops.get.ts
@@ -12,3 +12,3 @@ export default defineEventHandler(async (event) => {
   const user = await requireUser(event)
-  const limit = 20
+  const limit = Number(getQuery(event).limit ?? 20)
   return listDrops(user, { limit })
\`\`\`\`
::
`

// Rows of each file: the hunk, then the lines with old/new 12, old 13, new 13, old/new 14.
const row = (pull, n) => `#cd-${pull}xfile1 > div > table > tbody > tr:nth-of-type(${n})`

const base = "a".repeat(40)
const head = "b".repeat(40)
const patch = pullBlock(PR).split("\n").slice(5, -3).join("\n")

function diffResponse(url, currentPatch = patch) {
  const { pathname } = new URL(url)
  if (pathname === "/repos/acme/app/pulls/12") return Response.json({ base: { sha: base }, head: { sha: head } })
  if (pathname === `/repos/acme/app/compare/${base}...${head}`)
    return Response.json({ files: [{ filename: "server/api/drops.get.ts", patch: currentPatch }] })
  assert.equal(pathname, "/repos/acme/app/pulls/12/reviews")
  return Response.json([])
}

async function pullDrop() {
  insertDrop("doc", { title: "Plan", slug: "plan", resources: JSON.stringify([{ url: PR }]) })
  objects.set("doc.md", { body: new Blob([`${pullBlock(PR)}\n${pullBlock(OTHER_PR)}`]), uploadedAt: new Date() })
  await connect()
  await comment("doc", "Read it once", `${row(1, 2)} > td:nth-of-type(2) > p > span`)
  await comment("doc", "Why 20?", row(1, 3))
  await comment("doc", "Cap it", row(1, 4))
  await comment("doc", "About the whole plan")
  await comment("doc", "On the hunk header", row(1, 1))
  await comment("doc", "On the other pull request", row(2, 4))
}

test("comments on diff rows of the reviewed pull request go to GitHub as line comments, the rest in the body", async () => {
  await pullDrop()
  const history = []
  vi.stubGlobal("fetch", async (url, init = {}) => {
    if (init.method !== "POST") return diffResponse(url)
    history.push(JSON.parse(init.body))
    return Response.json({ html_url: `${PR}#pullrequestreview-1` })
  })
  assert.equal((await review("doc", { event: "COMMENT", message: "Two nits" })).comments, 6)
  assert.equal(history.length, 1)
  const [{ body, comments, commit_id }] = history
  assert.equal(commit_id, head)
  assert.deepEqual(
    comments.map(({ body, ...line }) => ({ ...line, text: body.split("\n")[0] })),
    [
      { path: "server/api/drops.get.ts", side: "RIGHT", line: 12, text: "Read it once" },
      { path: "server/api/drops.get.ts", side: "LEFT", line: 13, text: "Why 20?" },
      { path: "server/api/drops.get.ts", side: "RIGHT", line: 13, text: "Cap it" },
    ],
  )
  assert.match(comments[1].body, /\[comment 2\]\(https:\/\/drop\.example\/d\/[^/]+\/plan\?comment=2\)/)
  assert.match(body, /^Two nits\n/)
  for (const text of ["About the whole plan", "On the hunk header", "On the other pull request"])
    assert.match(body, new RegExp(`> ${text}`))
  for (const text of ["Read it once", "Why 20", "Cap it"]) assert.doesNotMatch(body, new RegExp(text))
  assert.match(body, /<!-- drop-review:v1:(?: \S+){6} -->$/)
})

test("a stale pasted row stays in the review body even when its coordinate is still valid", async () => {
  await pullDrop()
  const history = []
  const currentPatch = patch.replace("+12,3", "+12,4").replace("+  const limit", "+  audit(user)\n+  const limit")
  vi.stubGlobal("fetch", async (url, init = {}) => {
    if (init.method !== "POST") return diffResponse(url, currentPatch)
    history.push(JSON.parse(init.body))
    return Response.json({ html_url: `${PR}#pullrequestreview-1` })
  })
  assert.equal((await review("doc", { event: "COMMENT" })).comments, 6)
  assert.equal(history.length, 1)
  assert.match(history[0].body, /> Cap it/)
  assert.equal(history[0].commit_id, head)
  assert.equal(history[0].comments.length, 2)
  assert.match(history[0].body, /<!-- drop-review:v1:(?: \S+){6} -->$/)
})

test("a missing Markdown source does not prevent review delivery", async () => {
  await pullDrop()
  objects.delete("doc.md")
  const history = reviewHistory()
  assert.equal((await review("doc", { event: "COMMENT" })).comments, 6)
  assert.equal(history.length, 1)
  assert.match(history[0].body, /> Cap it/)
  assert.match(history[0].body, /<!-- drop-review:v1:(?: \S+){6} -->$/)
})

test("an unavailable GitHub comparison leaves all comments in the review body", async () => {
  await pullDrop()
  const history = []
  vi.stubGlobal("fetch", async (url, init = {}) => {
    if (new URL(url).pathname.startsWith("/repos/acme/app/compare/")) return new Response(null, { status: 403 })
    if (init.method !== "POST") return diffResponse(url)
    history.push(JSON.parse(init.body))
    return Response.json({ html_url: `${PR}#pullrequestreview-1` })
  })
  assert.equal((await review("doc", { event: "COMMENT" })).comments, 6)
  assert.equal(history.length, 1)
  assert.equal(history[0].comments, undefined)
  assert.equal(history[0].commit_id, undefined)
  assert.match(history[0].body, /> Cap it/)
  assert.match(history[0].body, /<!-- drop-review:v1:(?: \S+){6} -->$/)
})

test("when GitHub refuses the line comments, the review sends every comment in its body", async () => {
  await pullDrop()
  const history = []
  vi.stubGlobal("fetch", async (url, init = {}) => {
    if (init.method !== "POST") return diffResponse(url)
    const sent = JSON.parse(init.body)
    history.push(sent)
    if (sent.comments)
      return Response.json(
        { message: "Unprocessable Entity", errors: ["Pull request review thread line must be part of the diff"] },
        { status: 422 },
      )
    return Response.json({ html_url: `${PR}#pullrequestreview-2` })
  })
  const sent = await review("doc", { event: "COMMENT" })
  assert.deepEqual(sent, { url: `${PR}#pullrequestreview-2`, comments: 6 })
  assert.equal(history.length, 2)
  assert.equal(history[1].comments, undefined)
  assert.equal(history[1].commit_id, undefined)
  for (const text of ["Read it once", "Why 20\\?", "Cap it", "About the whole plan", "On the other pull request"])
    assert.match(history[1].body, new RegExp(`> ${text}`))
})

const SITE = "https://*.preview.example.com"
const PULLS = { repo: "acme/app", label: "pr{number}-demo" }
const PREVIEW = "https://pr12-demo.preview.example.com"

test("a preview's pull request is the number in its label, in the configured repository", () => {
  assert.deepEqual(previewPull(SITE, PULLS, PREVIEW), {
    repo: "acme/app",
    number: 12,
    url: "https://github.com/acme/app/pull/12",
  })
  assert.equal(
    previewPull(SITE, { repo: "acme/app", label: "{number}" }, "https://1234.preview.example.com").number,
    1234,
  )
  for (const origin of [
    "https://pr12-demo.other.example.com",
    "https://pr12-demo.preview.example.com:8443",
    "https://pr12-demo-x.preview.example.com",
    "https://xpr12-demo.preview.example.com",
    "https://pr-demo.preview.example.com",
    "https://pr012-demo.preview.example.com",
    "https://pr1234567890123456-demo.preview.example.com",
    "https://pr1a-demo.preview.example.com",
    "https://a.pr12-demo.preview.example.com",
    "http://pr12-demo.preview.example.com",
  ])
    assert.equal(previewPull(SITE, PULLS, origin), null, origin)
  assert.equal(previewPull("https://pr12-demo.preview.example.com", PULLS, PREVIEW), null)
})

test("a preview label template needs {number} once among label characters, and an owner/name repository", () => {
  assert.equal(previewPullsProblem(SITE, PULLS), null)
  assert.equal(previewPullsProblem(SITE, { repo: "acme/app", label: "{number}" }), null)
  assert.match(previewPullsProblem("https://example.com", PULLS), /pattern/)
  for (const repo of ["acme", "acme/app/x", "https://github.com/acme/app", "acme/ app"])
    assert.match(previewPullsProblem(SITE, { ...PULLS, repo }), /owner\/name/, repo)
  for (const label of ["pr-demo", "pr{number}-{number}", "pr{NUMBER}"])
    assert.match(previewPullsProblem(SITE, { ...PULLS, label }), /exactly once/, label)
  for (const label of [
    "PR{number}",
    "pr_{number}",
    "-{number}",
    "{number}-",
    "pr.{number}",
    `${"a".repeat(49)}{number}`,
  ])
    assert.match(previewPullsProblem(SITE, { ...PULLS, label }), /host label/, label)
})

function previewSite(pulls = PULLS) {
  insertDrop("site", {
    kind: "site",
    blob_key: null,
    site_url: SITE,
    ...(pulls ? { preview_pulls: JSON.stringify(pulls) } : {}),
  })
}
const pageComment = (page, body) =>
  within(
    commentsPost,
    request("/api/drops/site/comments", {
      method: "POST",
      body: { kind: "page", selector: "", ox: 0, oy: 0, page, body },
      params: { id: "site" },
    }),
  )

test("on a pattern site, the review goes to the preview's pull request with only that preview's comments", async () => {
  previewSite()
  await connect()
  await pageComment(`${PREVIEW}/checkout`, "On PR 12")
  await pageComment("https://pr13-demo.preview.example.com/checkout", "On PR 13")
  const posted = []
  vi.stubGlobal("fetch", async (url, init = {}) => {
    if (init.method !== "POST") return Response.json([])
    posted.push({ url, body: JSON.parse(init.body).body })
    return Response.json({ html_url: `${PR}#pullrequestreview-1` })
  })
  assert.equal((await review("site", { preview: PREVIEW, event: "COMMENT" })).comments, 1)
  assert.equal(posted[0].url, "https://api.github.com/repos/acme/app/pulls/12/reviews")
  assert.match(posted[0].body, /> On PR 12/)
  assert.doesNotMatch(posted[0].body, /On PR 13/)
})

test("on a pattern site, a target that isn't the preview's pull request is refused without calling GitHub", async () => {
  previewSite()
  await connect()
  const fetch = vi.fn(async () => Response.json([]))
  vi.stubGlobal("fetch", fetch)
  for (const preview of ["https://pr13-demo.preview.example.com", "https://pr12-demo.other.example.com", undefined])
    await assert.rejects(
      () => review("site", { preview, event: "COMMENT", message: "hi" }),
      (error) => error.status === 409 && error.data.targetChanged === true,
    )
  assert.equal(fetch.mock.calls.length, 0)
})

test("a pattern site offers the review only once its previews name their pull requests", async () => {
  previewSite(null)
  assert.equal(await githubReviewOf(await findDrop("site"), who), undefined)
  sql.exec(`UPDATE drops SET preview_pulls = '${JSON.stringify(PULLS)}' WHERE id = 'site'`)
  await connect()
  assert.deepEqual(await githubReviewOf(await findDrop("site"), who), { previews: PULLS, connected: true })
  sql.exec(`UPDATE drops SET resources = '${JSON.stringify([{ url: OTHER_PR }])}' WHERE id = 'site'`)
  assert.equal((await githubReviewOf(await findDrop("site"), who)).number, 13, "a linked pull request wins")
})

const mcp = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools: [publish, updateTool] })
async function call(tool, input) {
  const event = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: tool.name, arguments: input },
      }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await mcp(event), event)).text()
  const { result } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
  return result.isError ? { error: result.content[0].text } : result.structuredContent
}
const previewsOf = async (id) => (await findDrop(id)).previewPulls

test("people who edit a pattern site set and clear its previews' pull requests through publish and update_drop", async () => {
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const site = await call(publish, {
    site: { url: SITE, previewPulls: { repo: " acme/app ", label: "pr{number}-demo" } },
    note: "Previews",
    lifetime: "review",
  })
  assert.ok(site.id, site.error)
  assert.deepEqual(await previewsOf(site.id), PULLS)
  assert.match(
    (await call(updateTool, { id: site.id, previewPulls: { repo: "acme/app", label: "pr-demo" } })).error,
    /exactly once/,
  )
  assert.deepEqual(await previewsOf(site.id), PULLS)
  const exact = await call(publish, { site: { url: PREVIEW }, note: "One preview", lifetime: "review" })
  assert.match((await call(updateTool, { id: exact.id, previewPulls: PULLS })).error, /pattern/)
  sql.exec(`UPDATE drops SET share = 'public_comment' WHERE id = '${site.id}'`)
  state.who = { ...who, userId: "reviewer" }
  assert.match((await call(updateTool, { id: site.id, previewPulls: null })).error, /No drop/)
  state.who = who
  await call(updateTool, { id: site.id, previewPulls: null })
  assert.equal(await previewsOf(site.id), null)
})
