// The Inbox CLI and the mention listener as real processes that share one expired sign-in.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { text } from "node:stream/consumers"
import { fileURLToPath } from "node:url"
import { test } from "vite-plus/test"
import { fileStore, savedToken } from "../../scripts/inbox.mjs"
import { sessionStore } from "../../scripts/mentions.mjs"

const SESSION = "01a29a47-a599-7580-a514-c4949ed8ca42"

test("the CLI and listener refresh a shared sign-in once", () => sharedRefresh("normal"), 20_000)
test("a refresh without rotation keeps the previous refresh token", () => sharedRefresh("unchanged"), 20_000)

async function sharedRefresh(mode) {
  const root = mkdtempSync(join(tmpdir(), "drop-sign-in-"))
  const children = []
  let env
  const start = (script, command) => {
    const path = fileURLToPath(new URL(`../../scripts/${script}`, import.meta.url))
    const child = spawn(process.execPath, [path, command], { env, stdio: ["ignore", "pipe", "pipe"] })
    children.push(child)
    return { child, output: Promise.all([text(child.stdout), text(child.stderr)]), exit: once(child, "exit") }
  }
  const refreshed = []
  const used = []
  let cli
  const listened = Promise.withResolvers()
  const server = createServer(async (request, response) => {
    const body = await text(request)
    const answer = (data) => response.setHeader("content-type", "application/json").end(JSON.stringify(data))
    if (request.url === "/api/auth/oauth2/token") {
      refreshed.push(new URLSearchParams(body).get("refresh_token"))
      // Hold the first refresh while the other process starts and finds the same expired token.
      if (refreshed.length === 1) {
        cli = start("inbox.mjs", "list")
        if (mode === "normal") await new Promise((done) => setTimeout(done, 1500))
        if (mode === "unchanged") return answer({ access_token: "new", expires_in: 3600 })
      }
      return answer({ access_token: "new", refresh_token: "refresh-2", expires_in: 3600 })
    }
    used.push([request.url, request.headers.authorization])
    if (request.url === "/mcp") listened.resolve()
    answer({ items: [], following: [] })
  })
  try {
    await once(server.listen(0, "127.0.0.1"), "listening")
    const origin = `http://127.0.0.1:${server.address().port}`
    env = { PATH: process.env.PATH, HOME: root, XDG_CONFIG_HOME: root, DROP_URL: origin }
    const signIn = fileStore(env)
    signIn.set(origin, { clientId: "script", accessToken: "old", refreshToken: "refresh-1", expiresAt: 0 })
    sessionStore(env).set({ agent: "codex", session: SESSION, cwd: root, origin, key: crypto.randomUUID() })

    const listener = start("mentions.mjs", "listen")
    await Promise.race([
      listened.promise,
      listener.exit.then(async () => assert.fail((await listener.output).join("\n"))),
    ])
    const [code] = await cli.exit
    assert.equal(code, 0, (await cli.output).join("\n"))
    assert.deepEqual(refreshed, ["refresh-1"])
    assert.deepEqual(new Set(used.map(([url]) => url)), new Set(["/mcp", "/api/inbox"]))
    assert.ok(used.every(([, authorization]) => authorization === "Bearer new"))
    assert.equal(signIn.get(origin).refreshToken, mode === "unchanged" ? "refresh-1" : "refresh-2")
  } finally {
    for (const child of children) child.kill()
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
}

test("a truncated rotation leaves the sign-in untouched and neither client replays it", async () => {
  const root = mkdtempSync(join(tmpdir(), "drop-sign-in-"))
  try {
    const env = { XDG_CONFIG_HOME: root }
    const base = new URL("https://drop.example")
    const store = fileStore(env)
    const original = { clientId: "script", accessToken: "old", refreshToken: "refresh-1", expiresAt: 0 }
    store.set(base.origin, original)
    const requests = []
    const fetch = async (_, { body }) => {
      const token = body.get("refresh_token")
      requests.push(token)
      if (token === "fresh") return Response.json({ access_token: "new", refresh_token: "next" })
      return requests.length === 1 ? new Response("{") : new Response("{}", { status: 400 })
    }
    const read = () => savedToken({ base, store: fileStore(env), fetch, now: Date.now })
    await Promise.all([assert.rejects(read(), /incomplete/), assert.rejects(read(), /incomplete/)])
    assert.deepEqual(requests, ["refresh-1"])
    assert.deepEqual(store.get(base.origin), original)
    store.set(base.origin, { ...original, refreshToken: "fresh" })
    assert.equal(await read(), "new")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
