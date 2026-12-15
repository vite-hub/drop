import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { migrate, reset, sql, state } from "../cost/harness.mjs"

const { default: authorize } = await import("../../server/console-authorize.ts")
const { authAccessLines } = await import("../../server/utils/auth-console.ts")
const { default: contentMiddleware } = await import("../../server/middleware/0.05.content-origin.ts")
const { H3Event } = await import("h3")
const user = { id: "operator", email: "operator@example.com", emailVerified: true, role: "member" }
const request = new Request("https://drop.example/_vitehub/rpc", { method: "POST" })
/** A call signed by the ViteHub Console for `email`. */
const signed = (email) => ({
  via: "console",
  request,
  key: "CONSOLE_TEST",
  user: { id: "console-user", email, emailVerified: true },
})

migrate()
beforeEach(() => {
  reset()
  Object.assign(state, { members: "", contentOrigin: "" })
  sql
    .prepare("INSERT INTO user (id, name, email, email_verified, role) VALUES (?, 'Operator', ?, 1, 'member')")
    .run(user.id, user.email)
})

test("only a verified app admin gets every Console section", async () => {
  const member = { sections: ["site", "comments:read"] }
  const owner = { ...signed(user.email), team: { id: "team", role: "owner" } }
  assert.deepEqual(await authorize(owner), member)
  sql.prepare("UPDATE user SET role = 'admin' WHERE id = ?").run(user.id)
  assert.equal(await authorize(owner), true)
  const unverified = { ...signed(user.email), user: { id: "console-user", email: user.email } }
  assert.deepEqual(await authorize(unverified), member)
  assert.deepEqual(await authorize(signed("member@example.com")), member)
  assert.deepEqual(await authorize(signed(undefined)), member)
  for (const surface of ["cli", "mcp"]) {
    const access = await authorize({ ...signed("member@example.com"), surface })
    assert.deepEqual(access.sections, ["site", "comments:read"])
  }
  sql.prepare("UPDATE user SET email_verified = 0 WHERE id = ?").run(user.id)
  assert.deepEqual(await authorize(owner), member)
  sql.prepare("UPDATE user SET email_verified = 1, banned = 1 WHERE id = ?").run(user.id)
  assert.deepEqual(await authorize(owner), member)
  sql.prepare("UPDATE user SET banned = 0, role = 'member' WHERE id = ?").run(user.id)
  assert.deepEqual(await authorize(owner), member)
})

test("first admin setup opens only Auth in addition to the usual member sections", async () => {
  const owner = { ...signed(user.email), team: { id: "team", role: "owner" } }
  for (const context of [owner, { ...owner, surface: "mcp" }]) {
    state.firstAdminContext = context
    assert.deepEqual(await authorize(context), { sections: ["site", "comments:read", "auth"] })
    state.firstAdminContext = undefined
    assert.deepEqual(await authorize(context), { sections: ["site", "comments:read"] })
  }
})

test("only the browser Site access handoff can request page write grants", async () => {
  const body = { t: "q", i: "test", m: "site.access", a: [{}] }
  const signedBody = (payload) => ({
    ...signed("member@example.com"),
    request: new Request(request.url, { method: "POST", body: payload }),
  })
  const handoff = signedBody(JSON.stringify(body))
  assert.deepEqual(await authorize(handoff), {
    sections: ["site", "comments"],
    grants: ["comments-read", "comments-write"],
  })
  assert.deepEqual(await handoff.request.json(), body, "the SDK still needs to read and verify the signed body")
  const readOnly = { sections: ["site", "comments:read"] }
  for (const surface of ["cli", "mcp"]) {
    assert.deepEqual(await authorize({ ...signedBody(JSON.stringify(body)), surface }), readOnly)
  }
  for (const payload of [
    JSON.stringify({ ...body, m: "comments.edit", a: [{ body: "site.access" }] }),
    JSON.stringify([body]),
    JSON.stringify(body).padEnd(4097),
  ]) {
    assert.deepEqual(await authorize(signedBody(payload)), readOnly)
  }
})

test("the CLI key gets every section, and agents get none", async () => {
  assert.equal(await authorize({ via: "cli", request, key: "CI" }), true)
  assert.equal(await authorize({ via: "agent", request, user }), false)
})

test("content-origin hosts never reach the Console", async () => {
  state.contentOrigin = "https://*-drop.vitehub.dev"
  for (const hostname of [`${"a".repeat(26)}-drop.vitehub.dev`, "stray-drop.vitehub.dev"])
    for (const path of ["/_vitehub/rpc", "/_vitehub/console/status"])
      for (const method of ["GET", "POST"]) {
        const request = new Request(`https://${hostname}${path}`, { method })
        assert.equal((await authorize({ ...signed(user.email), request })).status, 404)
        assert.equal((await contentMiddleware(new H3Event(request))).status, 404)
      }
})

test("access notes describe the sign-in methods", () => {
  const open = authAccessLines({ proxied: false, password: false })
  assert.deepEqual(open, ["Sign-in uses GitHub."])
  const proxied = authAccessLines({ proxied: true, password: true }).join("\n")
  assert.match(proxied, /oauth2-proxy/)
  assert.match(proxied, /Email and password/)
})
