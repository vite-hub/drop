import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3, H3Event } from "vite-hub/server"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"

migrate()
beforeEach(() => {
  reset()
  sql.exec("INSERT INTO user (id, name, email) VALUES ('other', 'Owner', 'other@example.com')")
})

test("existing accounts can remain unnamed and the database rejects case-only collisions", () => {
  assert.deepEqual(
    sql
      .prepare("SELECT username FROM user")
      .all()
      .map((row) => row.username),
    [null, null],
  )
  sql.exec("UPDATE user SET username = 'ana' WHERE id = 'owner'")
  assert.throws(() => sql.exec("UPDATE user SET username = 'Ana' WHERE id = 'other'"), /unique constraint/i)
})

const { authRequest } = await import("../../server/utils/logs.ts")
const { availableUsername, claimUsername, initializeUsername, rememberGithubLogin } =
  await import("../../server/utils/usernames.ts")

test("a concurrent claim has one winner and one free alternative", async () => {
  const claimed = await Promise.all([claimUsername("owner", "Ana"), claimUsername("other", "ana")])
  assert.deepEqual(claimed.filter(Boolean), ["ana"])
  const loser = claimed[0] ? "other" : "owner"
  assert.equal(await availableUsername(loser, "ANA"), "ana-2")
  assert.equal(sql.prepare("SELECT username FROM user WHERE id = ?").get(loser).username, null)
})

test("initial names use a free GitHub login only once", async () => {
  const github = (userId, login) =>
    authRequest.run(new H3Event(new Request("https://drop.example")), () => {
      rememberGithubLogin(login)
      return initializeUsername({ providerId: "github", userId })
    })
  sql.exec("INSERT INTO user (id, name, email) VALUES ('third', 'Third', 'third@example.com')")
  await Promise.all([github("owner", "Ana"), github("other", "ana"), github("third", "ANA")])
  assert.deepEqual(
    sql
      .prepare("SELECT username FROM user ORDER BY username")
      .all()
      .map((row) => row.username),
    ["ana", "ana-2", "ana-3"],
  )
  await claimUsername("owner", "custom")
  await github("owner", "changed")
  assert.equal(sql.prepare("SELECT username FROM user WHERE id='owner'").get().username, "custom")
})

test("other providers suggest a visible name or a neutral name, never an email", async () => {
  sql.exec("UPDATE user SET name = 'Ana García' WHERE id = 'owner'; UPDATE user SET name = email WHERE id = 'other'")
  for (const userId of ["owner", "other"]) await initializeUsername({ userId, providerId: "credential" })
  assert.deepEqual(
    sql
      .prepare("SELECT username FROM user ORDER BY username")
      .all()
      .map((row) => row.username),
    ["ana-garcia", "member"],
  )
})

const { default: availability } = await import("../../server/api/me/username.get.ts")
const { default: save } = await import("../../server/api/me/username.put.ts")
const { default: me } = await import("../../server/api/me.get.ts")
const app = new H3().get("/api/me", me).get("/api/me/username", availability).put("/api/me/username", save)
const request = (path, body) =>
  app.fetch(
    new Request(
      "https://drop.example/api/me" + path,
      body && {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ),
  )

test("only the signed-in person can claim or edit their own username", async () => {
  const change = () => request("/username", { username: "Ana" })
  assert.equal((await change()).status, 401)
  state.who = { ...who, actorKind: "agent" }
  assert.equal((await change()).status, 403)
  assert.equal((await request("/username?username=ana")).status, 403)
  state.who = who
  for (const username of ["", "a b", "a-", "a--b", "é", "x".repeat(40), "private@example.com"])
    assert.equal((await request("/username", { username })).status, 400, username)
  assert.equal((await request("/username", { username: "ana", userId: "other" })).status, 400)
  assert.deepEqual(await (await change()).json(), { username: "ana" })
  assert.equal(sql.prepare("SELECT username FROM user WHERE id = 'owner'").get().username, "ana")
  state.who = { ...who, username: "ana" }
  assert.equal((await (await request("")).json()).username, "ana")
  assert.deepEqual(await (await request("/username?username=ANA")).json(), { suggestion: "ana" })
  state.who = { ...who, userId: "other" }
  assert.deepEqual(await (await request("/username?username=ANA")).json(), { suggestion: "ana-2" })
  const conflict = await change()
  assert.equal(conflict.status, 409)
  assert.equal((await conflict.json()).data.suggestion, "ana-2")
  state.who = who
  assert.equal((await request("/username", { username: "ana-new" })).status, 200)
  state.who = { ...who, userId: "other" }
  assert.equal((await change()).status, 200)
  assert.equal(sql.prepare("SELECT email FROM user WHERE username = 'ana'").get().email, "other@example.com")
})

test("throttling username checks or edits never changes the account", async () => {
  state.who = who
  state.failBurst = true
  assert.equal((await request("/username?username=ana")).status, 429)
  assert.equal((await request("/username", { username: "ana" })).status, 429)
  assert.deepEqual(
    state.bursts.map(({ bucket, key }) => [bucket, key]),
    [
      ["username-check", who.userId],
      ["username-change", who.userId],
    ],
  )
  assert.equal(sql.prepare("SELECT username FROM user WHERE id = 'owner'").get().username, null)
})
