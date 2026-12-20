import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { afterEach, beforeEach, vi } from "vite-plus/test"
import { insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { authRequest } = await import("../../server/utils/logs.ts")
const { saveGrant } = await import("../../server/utils/github-review.ts")

export const PR = "https://github.com/acme/app/pull/12"
export const mona = {
  login: "mona",
  id: 7,
  avatar_url: "https://avatars.example/mona",
  html_url: "https://github.com/mona",
}
export const hubot = {
  login: "hubot",
  id: 8,
  avatar_url: "https://avatars.example/hubot",
  html_url: "https://github.com/hubot",
}

export const THREADS = {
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

export function setupGitHubReview() {
  migrate()
  beforeEach(() => {
    reset()
    sql.exec("DELETE FROM account")
    state.githubClientId = "Iv1.client"
    state.githubClientSecret = "client-secret"
    state.who = { ...who, role: "admin" }
  })
  afterEach(() => vi.unstubAllGlobals())
}

export function stubGitHub(handle) {
  vi.stubGlobal("fetch", async (input, init) => {
    const req = new Request(input, init)
    assert.equal(req.headers.get("authorization"), "Bearer gho_person")
    return handle(req, new URL(req.url))
  })
}

export function runDropRoute(handler, route, id = "doc", init) {
  const event = new H3Event(new Request(`https://drop.example/api/drops/${id}/${route}`, init))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return authRequest.run(event, () => handler(event))
}

export const connect = () =>
  saveGrant(new H3Event(new Request("https://drop.example/")), "owner", {
    token: "gho_person",
    expiresAt: undefined,
    refreshToken: undefined,
    refreshTokenExpiresAt: undefined,
    login: "owner",
    id: 42,
  })

export async function linked() {
  insertDrop("doc", { resources: JSON.stringify([{ url: PR }]) })
  await connect()
}
