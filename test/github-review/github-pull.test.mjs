import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: pullGet } = await import("../../server/api/drops/[id]/github-pull.get.ts")
const { authRequest } = await import("../../server/utils/logs.ts")
const { saveGrant } = await import("../../server/utils/github-review.ts")

migrate()

const PR = "https://github.com/acme/app/pull/12"
const HEAD = "b".repeat(40)
const mona = { login: "mona", id: 7, avatar_url: "https://avatars.example/mona", html_url: "https://github.com/mona" }
const hubot = {
  login: "hubot",
  id: 8,
  avatar_url: "https://avatars.example/hubot",
  html_url: "https://github.com/hubot",
}

const GITHUB = {
  "/repos/acme/app/pulls/12": {
    number: 12,
    title: "Add the workbench",
    body: "Closes **#3**",
    state: "open",
    draft: false,
    user: mona,
    html_url: PR,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    closed_at: null,
    merged_at: null,
    mergeable_state: "blocked",
    additions: 40,
    deletions: 2,
    changed_files: 3,
    commits: 2,
    labels: [{ name: "feature", color: "a2eeef", description: null }],
    requested_reviewers: [hubot],
    requested_teams: [],
    head: { ref: "feat/workbench", sha: HEAD },
    base: { ref: "main", sha: "a".repeat(40) },
  },
  [`/repos/acme/app/commits/${HEAD}/check-runs`]: {
    total_count: 2,
    check_runs: [
      {
        id: 1,
        name: "build",
        status: "completed",
        conclusion: "success",
        html_url: "https://github.com/acme/app/runs/1",
        started_at: "2026-12-01T11:00:00Z",
        completed_at: "2026-12-01T11:05:00Z",
      },
      { id: 2, name: "test", status: "in_progress", conclusion: null, html_url: "https://github.com/acme/app/runs/2" },
    ],
  },
  [`/repos/acme/app/commits/${HEAD}/status`]: { statuses: [] },
  "/graphql": {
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
  },
  "/repos/acme/app/issues/12/comments": [
    {
      id: 200,
      body: "Looks close",
      user: hubot,
      created_at: "2026-12-01T13:00:00Z",
      updated_at: "2026-12-01T13:00:00Z",
      html_url: `${PR}#issuecomment-200`,
    },
  ],
  "/repos/acme/app/issues/12/timeline": [
    {
      event: "committed",
      sha: "c".repeat(40),
      message: "feat: first pass\n\nbody",
      author: { name: "Mona", date: "2026-12-01T10:30:00Z" },
      html_url: `https://github.com/acme/app/commit/${"c".repeat(40)}`,
    },
    { event: "labeled", id: 300, actor: mona, label: { name: "feature" }, created_at: "2026-12-01T10:40:00Z" },
    {
      event: "reviewed",
      id: 301,
      user: { ...hubot, login: "octo", id: 9 },
      state: "approved",
      body: "",
      submitted_at: "2026-12-01T14:00:00Z",
      html_url: `${PR}#pullrequestreview-301`,
    },
  ],
}

beforeEach(() => {
  reset()
  sql.exec("DELETE FROM account")
  state.githubClientId = "Iv1.client"
  state.githubClientSecret = "client-secret"
  state.who = { ...who, role: "admin" }
})

afterEach(() => vi.unstubAllGlobals())

/** Answers GitHub from `GITHUB`, with `overrides` by path, and returns the paths asked. */
function github(overrides = {}) {
  const asked = []
  vi.stubGlobal("fetch", async (input, init) => {
    const req = new Request(input, init)
    const { pathname } = new URL(req.url)
    assert.equal(req.method === "GET" || pathname === "/graphql", true, `${req.method} ${pathname} writes to GitHub`)
    assert.equal(req.headers.get("authorization"), "Bearer gho_person")
    asked.push(pathname)
    let answer = { ...GITHUB, ...overrides }[pathname]
    if (typeof answer === "function") answer = answer(new URL(req.url))
    if (answer instanceof Response) return answer.clone()
    return answer ? Response.json(answer) : new Response("Not Found", { status: 404 })
  })
  return asked
}

function read(id = "doc") {
  const event = new H3Event(new Request(`https://drop.example/api/drops/${id}/github-pull`))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return authRequest.run(event, () => pullGet(event))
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

test("a linked drop reads its pull request's details, reviewers, checks, comments and history", async () => {
  await linked()
  const asked = github()
  const pull = await read()
  assert.deepEqual(pull.pull, { url: PR, repo: "acme/app", number: 12 })
  assert.deepEqual(pull.errors, {})
  assert.deepEqual(pull.details, {
    number: 12,
    title: "Add the workbench",
    body: "Closes **#3**",
    state: "open",
    isDraft: false,
    author: { login: "mona", id: "7", avatarUrl: mona.avatar_url, url: mona.html_url, isBotHint: false },
    branches: { head: { ref: "feat/workbench", sha: HEAD }, base: { ref: "main", sha: "a".repeat(40) } },
    labels: [{ name: "feature", colour: "a2eeef" }],
    stats: { additions: 40, deletions: 2, changedFileCount: 3, commitCount: 2 },
    url: PR,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    mergeState: "blocked",
  })
  assert.deepEqual(
    pull.reviewers.map(({ actor, state }) => [actor.login, state]),
    [
      ["hubot", "pending"],
      ["octo", "approved"],
    ],
  )
  assert.deepEqual(pull.checks.summary, { state: "pending", total: 2, failed: 0, url: `${PR}/checks` })
  assert.deepEqual(pull.checks.items, [
    {
      id: "1",
      name: "build",
      state: "success",
      url: "https://github.com/acme/app/runs/1",
      startedAt: "2026-12-01T11:00:00.000Z",
      completedAt: "2026-12-01T11:05:00.000Z",
    },
    { id: "2", name: "test", state: "pending", url: "https://github.com/acme/app/runs/2" },
  ])
  assert.deepEqual(pull.comments, [
    {
      source: "github",
      id: "github:PRRT_1",
      kind: "text",
      body: "Rename this",
      authorId: "github:8",
      authorName: "hubot",
      authorImage: hubot.avatar_url,
      createdAt: Date.parse("2026-12-01T12:00:00Z"),
      url: `${PR}#discussion_r100`,
      resolved: true,
      path: "src/app.ts",
      line: 14,
      side: "right",
      outdated: false,
      replies: [
        {
          id: "github:101",
          body: "Done",
          authorId: "github:7",
          authorName: "mona",
          authorImage: mona.avatar_url,
          createdAt: Date.parse("2026-12-01T12:30:00Z"),
          url: `${PR}#discussion_r101`,
        },
      ],
    },
    {
      source: "github",
      id: "github:200",
      kind: "page",
      body: "Looks close",
      authorId: "github:8",
      authorName: "hubot",
      authorImage: hubot.avatar_url,
      createdAt: Date.parse("2026-12-01T13:00:00Z"),
      url: `${PR}#issuecomment-200`,
      resolved: false,
      replies: [],
    },
  ])
  assert.deepEqual(
    pull.events.map(({ kind, kindRaw, occurredAt, actor, summary }) => [
      kindRaw,
      kind,
      occurredAt,
      actor?.login,
      summary,
    ]),
    [
      ["opened", "state_change", "2026-12-01T10:00:00.000Z", "mona", "mona opened"],
      ["committed", "commit", "2026-12-01T10:30:00.000Z", undefined, "Mona committed ccccccc"],
      ["check", "other", "2026-12-01T11:05:00.000Z", undefined, "build finished (success)"],
      ["reviewed", "review", "2026-12-01T14:00:00.000Z", "octo", "octo reviewed (approved)"],
    ],
  )
  assert.equal(pull.events[1].url, `https://github.com/acme/app/commit/${"c".repeat(40)}`)
  assert.deepEqual(pull.events[3].detail, { type: "review", state: "approved", stateRaw: "approved", body: "" })
  assert.equal(asked.length, 8, `one read asked GitHub ${asked.length} times: ${asked.join(" ")}`)
  await read()
  assert.equal(asked.length, 8, "a second read within the cache's life asked GitHub again")
})

test("a merged pull request says who merged it and when", async () => {
  await linked()
  github({
    "/repos/acme/app/pulls/12": {
      ...GITHUB["/repos/acme/app/pulls/12"],
      state: "closed",
      merged: true,
      merged_at: "2026-12-03T09:00:00Z",
      closed_at: "2026-12-03T09:00:00Z",
      merged_by: hubot,
    },
  })
  const { details } = await read()
  assert.deepEqual(
    [details.state, details.mergedAt, details.mergedBy.login],
    ["merged", "2026-12-03T09:00:00.000Z", "hubot"],
  )
})

test("when GitHub fails one part, the rest of the pull request still comes, and the failure is not cached", async () => {
  await linked()
  github({ "/graphql": new Response("upstream down", { status: 502 }) })
  const pull = await read()
  assert.equal(pull.details.title, "Add the workbench")
  assert.equal(pull.checks.items.length, 2)
  assert.equal(pull.events.length, 4)
  assert.equal(pull.comments, undefined)
  assert.deepEqual(pull.errors, { comments: { code: "unreachable", message: "GitHub didn't answer. Try again." } })
  github()
  assert.equal((await read()).comments.length, 2)
})

test("unreadable checks leave the details and say the checks failed", async () => {
  await linked()
  const down = new Response("upstream down", { status: 502 })
  github({
    [`/repos/acme/app/commits/${HEAD}/check-runs`]: down,
    [`/repos/acme/app/commits/${HEAD}/status`]: down,
  })
  const pull = await read()
  assert.equal(pull.details.number, 12)
  assert.equal(pull.checks, undefined)
  assert.equal(pull.errors.checks.code, "unreachable")
  assert.deepEqual(Object.keys(pull.errors), ["checks"])
})

const issueComment = (id) => ({
  id,
  body: `comment ${id}`,
  user: hubot,
  created_at: "2026-12-02T13:00:00Z",
  updated_at: "2026-12-02T13:00:00Z",
  html_url: `${PR}#issuecomment-${id}`,
})

/** Serves `pages` pages of `size` comments, each linking to the next one. */
const commentPages = (pages, size) => (url) => {
  const page = Number(url.searchParams.get("page") ?? 1)
  const next = new URL(url)
  next.searchParams.set("page", String(page + 1))
  return new Response(
    JSON.stringify(Array.from({ length: size }, (_, index) => issueComment(1000 + page * size + index))),
    { headers: page < pages ? { link: `<${next}>; rel="next"` } : {} },
  )
}

test("comments past the first page are read too", async () => {
  await linked()
  github({ "/repos/acme/app/issues/12/comments": commentPages(3, 2) })
  const pull = await read()
  assert.equal(pull.comments.filter(({ kind }) => kind === "page").length, 6)
  assert.equal(pull.truncated, undefined)
})

test("a pull request with more comments than one read can hold says its comments are cut short", async () => {
  await linked()
  github({ "/repos/acme/app/issues/12/comments": commentPages(100, 10) })
  const pull = await read()
  assert.equal(pull.comments.filter(({ kind }) => kind === "page").length, 500)
  assert.deepEqual(pull.truncated, ["comments"])
})

test("checks GitHub only partly lets the app read say so and keep the rest", async () => {
  await linked()
  github({ [`/repos/acme/app/commits/${HEAD}/check-runs`]: new Response("Forbidden", { status: 403 }) })
  const pull = await read()
  assert.equal(pull.details.title, "Add the workbench")
  assert.ok(pull.checks)
  assert.equal(pull.errors.checks?.code, "forbidden")
})

test("checks that failed to load for another reason than permission are not blamed on the app", async () => {
  await linked()
  github({ [`/repos/acme/app/commits/${HEAD}/check-runs`]: new Response("upstream down", { status: 502 }) })
  const pull = await read()
  assert.ok(pull.checks)
  assert.equal(pull.errors.checks?.code, "unreachable")
})

test("a used-up GitHub rate limit says when to read again", async () => {
  await linked()
  const reset = Math.floor(Date.now() / 1000) + 3600
  const limited = new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
    status: 403,
    headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset), "content-type": "application/json" },
  })
  github(Object.fromEntries(Object.keys(GITHUB).map((path) => [path, limited])))
  const pull = await read()
  assert.equal(pull.details, undefined)
  for (const section of ["details", "reviewers", "checks", "comments", "events"])
    assert.deepEqual(pull.errors[section], {
      code: "rate_limited",
      message: "GitHub's rate limit is used up. Try again later.",
      retryAt: new Date(reset * 1000).toISOString(),
    })
})

test("a pull request GitHub hides from the reader's account says so", async () => {
  await linked()
  github(Object.fromEntries(Object.keys(GITHUB).map((path) => [path, undefined])))
  const pull = await read()
  assert.equal(pull.details, undefined)
  assert.equal(pull.errors.details.code, "forbidden")
})

test("a rejected GitHub token asks to connect again", async () => {
  await linked()
  const rejected = new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 })
  github(Object.fromEntries(Object.keys(GITHUB).map((path) => [path, rejected])))
  await assert.rejects(read, (error) => error.status === 409 && error.data.connect === true)
})

test("a drop that links no pull request answers 404 without asking GitHub", async () => {
  insertDrop("doc", {})
  await connect()
  const asked = github()
  await assert.rejects(read, (error) => error.status === 404)
  assert.equal(asked.length, 0)
})

test("without a connected GitHub account, the read asks to connect", async () => {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  const asked = github()
  await assert.rejects(read, (error) => error.status === 409 && error.data.connect === true)
  assert.equal(asked.length, 0)
})

test("only a signed-in instance admin in a browser who can open the drop reads its pull request", async () => {
  await linked()
  insertDrop("hidden", { visibility: "private", owner_id: "someone-else", resources: JSON.stringify([{ url: PR }]) })
  const asked = github()
  const denied = async (prepare, id) => {
    prepare()
    await assert.rejects(
      () => read(id),
      (error) => error.status === 404 || error.status === 401,
    )
  }
  await denied(() => (state.who = { ...who, role: "member" }))
  await denied(() => (state.who = { ...who, role: "admin", actorKind: "agent" }))
  await denied(() => (state.who = null))
  await denied(() => (state.who = { ...who, role: "admin" }), "hidden")
  await denied(() => (state.who = { ...who, role: "admin" }), "missing")
  await denied(() => {
    state.githubClientId = undefined
    state.githubClientSecret = undefined
  })
  assert.equal(asked.length, 0, "a denied reader reached GitHub")
})

test("one admin's cached pull request is not served to another admin", async () => {
  await linked()
  github()
  await read()
  sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run("second", "Second", "second@example.com")
  state.who = { ...who, role: "admin", userId: "second" }
  await assert.rejects(read, (error) => error.status === 409 && error.data.connect === true)
})
