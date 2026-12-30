// `drop-inbox login` end to end against a real Better Auth: the script registers, asks for a device code, a person approves
// it in the browser, and the token it saves passes the check every Drop route runs on an MCP token.
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"
import { createAuthMiddleware } from "better-auth/api"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { oauthDeviceAuthorization } from "@better-auth/oauth-provider"
// The package itself: vitest swaps `vite-hub/auth/mcp` for a stub (test/stubs.ts).
import { mcpOAuth } from "@vite-hub/auth/mcp"
import { expect, test, vi } from "vite-plus/test"
import { run, fileStore } from "../../scripts/inbox.mjs"
import { deviceConsent, deviceTokenLimit } from "../../server/utils/device-consent.ts"

// `verifyAppAccessToken()` is internal to @vite-hub/auth, so it is read from its built chunk, as extension-oauth does.
const dist = "node_modules/@vite-hub/auth/dist"
const chunk = readdirSync(dist).find((name) => /^mcp-token-[\w-]+\.js$/.test(name))
const { verifyAppAccessToken } = Object.values(await import(pathToFileURL(join(dist, chunk)).href)).find(
  (value) => typeof value?.verifyAppAccessToken === "function",
)

const origin = "https://drop.example.com"
const mcp = `${origin}/mcp`

// One Auth for the file: `mcpOAuth()` seeds its resources once for each process, so a second database would lack them.
const approved = Promise.withResolvers()
const finish = Promise.withResolvers()
let pauseApproval = false

async function setUp() {
  const options = {
    database: new DatabaseSync(":memory:"),
    baseURL: origin,
    secret: "test-secret-for-device-login-1234567890abcdef",
    emailAndPassword: { enabled: true },
    disabledPaths: ["/device/token"],
    rateLimit: {
      enabled: true,
      customRules: {
        "/oauth2/register": false,
        "/sign-up/email": false,
        "/device*": false,
        "/device/*": false,
        ...deviceTokenLimit,
      },
    },
    plugins: [
      ...mcpOAuth({ resource: mcp, loginPage: "/oauth" }),
      oauthDeviceAuthorization({ verificationUri: "/device", expiresIn: "10m" }),
      {
        id: "pause-approval",
        hooks: {
          after: [
            {
              matcher: (ctx) => pauseApproval && ctx.path === "/device/approve",
              handler: createAuthMiddleware(async () => {
                approved.resolve()
                await finish.promise
              }),
            },
          ],
        },
      },
      deviceConsent(),
    ],
  }
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const signUp = await auth.handler(
    new Request(`${origin}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana", email: "ana@example.com", password: "local-device-login-password" }),
    }),
  )
  assert.equal(signUp.status, 200, await signUp.clone().text())
  const cookie = signUp.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
  const inbox = []
  /** What the script's `fetch` reaches: Better Auth for its own routes, a stand-in Inbox for the rest. */
  const fetch = async (url, init = {}) => {
    const { pathname } = new URL(url)
    if (!pathname.startsWith("/api/auth/")) {
      inbox.push({ url: String(url), authorization: init.headers.authorization })
      return Response.json({ items: [], following: [] })
    }
    return auth.handler(new Request(url, init))
  }
  const browser = (path, body) =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: body ? "POST" : "GET",
        headers: { origin, cookie, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    )
  return { auth, fetch, browser, inbox }
}

const world = await setUp()

function script(world, { answer = "approve", now = Date.now } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "drop-inbox-"))
  const env = { DROP_URL: origin, XDG_CONFIG_HOME: dir }
  const lines = []
  const wait = async () => {
    const userCode = lines.join("\n").match(/code (\w{4}-?\w{4})/)?.[1]
    if (!userCode) return
    const opened = await world.browser(`/device?user_code=${userCode}`)
    expect(await opened.json()).toMatchObject({ status: "pending", resource: mcp })
    const done = await world.browser(`/device/${answer}`, { userCode })
    assert.equal(done.status, 200, await done.clone().text())
  }
  const call = (argv, extra = {}) =>
    run(argv, { env, fetch: world.fetch, out: (text) => lines.push(text), wait: extra.wait ?? wait, now, ...extra })
  return { call, lines, env, dir, wait }
}

test("login prints a link and a code, and the approved token passes Drop's MCP token check", async () => {
  const cli = script(world)
  await cli.call(["login"])
  expect(cli.lines[0]).toMatch(new RegExp(`^Open ${origin}/device\\?user_code=\\w+ and approve this script\\.$`))

  const saved = JSON.parse(readFileSync(join(cli.dir, "drop", "inbox.json"), "utf8"))[origin]
  expect(statSync(join(cli.dir, "drop", "inbox.json")).mode & 0o777).toBe(0o600)
  const claims = JSON.parse(Buffer.from(saved.accessToken.split(".")[1], "base64url").toString("utf8"))
  expect([claims.aud].flat()).toContain(mcp)
  expect(claims.scope).toBe("openid offline_access")

  await cli.call(["list"])
  expect(world.inbox).toEqual([{ url: `${origin}/api/inbox`, authorization: `Bearer ${saved.accessToken}` }])
  const url = new URL(`${origin}/api/inbox`)
  const [error, caller] = await verifyAppAccessToken(saved.accessToken, origin, url, world.auth)
  expect(error).toBeUndefined()
  expect(caller.user.email).toBe("ana@example.com")
  expect(caller.clientName).toBe("Drop inbox script")
})

test("a terminal can wait minutes for the approval, through an answer that says nothing", async () => {
  const cli = script(world)
  let polls = 0
  const statuses = []
  vi.useFakeTimers({ toFake: ["Date"] })
  await cli
    .call(["login"], {
      fetch: async (url, init) => {
        if (!String(url).endsWith("/oauth2/token")) return world.fetch(url, init)
        const response =
          polls === 10
            ? Response.json({ message: "Too many requests." }, { status: 429 })
            : await world.fetch(url, init)
        statuses.push(response.status)
        return response
      },
      wait: async (ms) => {
        vi.setSystemTime(Date.now() + ms)
        if (++polls === 30) await cli.wait()
        assert.ok(polls <= 30)
      },
    })
    .finally(() => vi.useRealTimers())
  expect(statuses).toEqual(statuses.map((_, index) => (index === 29 ? 200 : index === 9 ? 429 : 400)))
})

test("the plugin's own /device/token, which mints a browser session, is off", async () => {
  const token = await world.fetch(`${origin}/api/auth/device/token`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: "x",
      client_id: "x",
    }),
  })
  expect(token.status).toBe(404)
})

test("an expired access token is refreshed, and the new one works", async () => {
  const cli = script(world)
  await cli.call(["login"])
  const first = fileStore(cli.env).get(origin)
  await cli.call(["list"], { now: () => first.expiresAt + 1 })
  const second = fileStore(cli.env).get(origin)
  expect(second.accessToken).not.toBe(first.accessToken)
  expect(world.inbox.at(-1).authorization).toBe(`Bearer ${second.accessToken}`)
  const [error] = await verifyAppAccessToken(second.accessToken, origin, new URL(`${origin}/api/inbox`), world.auth)
  expect(error).toBeUndefined()
})

test("a denied code saves nothing, and logout forgets a saved sign-in", async () => {
  const denied = script(world, { answer: "deny" })
  await expect(denied.call(["login"])).rejects.toThrow("The sign-in was denied.")
  expect(fileStore(denied.env).get(origin)).toBeUndefined()

  const cli = script(world)
  await cli.call(["login"])
  await cli.call(["logout"])
  expect(fileStore(cli.env).get(origin)).toBeUndefined()
  await expect(cli.call(["list"])).rejects.toThrow(/inbox login/)
})

test("DROP_TOKEN still wins over a saved sign-in", async () => {
  const cli = script(world)
  await cli.call(["login"])
  await run(["list"], { env: { ...cli.env, DROP_TOKEN: "pasted" }, fetch: world.fetch, out() {} })
  expect(world.inbox.at(-1).authorization).toBe("Bearer pasted")
})

test("polling while approval is finishing issues a token with consent", async () => {
  const cli = script(world)
  pauseApproval = true
  let approval = Promise.resolve()
  try {
    await cli.call(["login"], {
      wait: () => {
        approval = cli.wait()
        return Promise.race([approved.promise, approval])
      },
    })
    const { accessToken } = fileStore(cli.env).get(origin)
    const [error] = await verifyAppAccessToken(accessToken, origin, new URL(`${origin}/api/inbox`), world.auth)
    expect(error).toBeUndefined()
  } finally {
    pauseApproval = false
    finish.resolve()
    await approval
  }
})
