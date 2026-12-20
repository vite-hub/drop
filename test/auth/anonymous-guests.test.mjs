import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { insertDrop, migrate, reset, sql, state } from "../cost/harness.mjs"
const { guestIdOf, guestOf } = await import("../../server/utils/guests.ts")
const { identify } = await import("../../server/utils/identity.ts")
const { default: dropCommentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")

// Guests are Better Auth anonymous users. A browser that still holds the legacy `__Host-drop_guest` cookie keeps the
// id it had, and a guest who signs up takes their comments to the new account.

const LEGACY = "0123456789abcdef0123456789abcdef"
const origin = "https://drop.example"

migrate()
beforeEach(() => {
  reset()
  state.who = null
  state.authApi = state.guestAuth.api
})

function request(path, { method = "GET", headers = {}, body } = {}) {
  const event = new H3Event(new Request(`${origin}${path}`, { method, headers, body }))
  event.context.log = { set() {}, error() {}, warn() {}, info() {} }
  event.context.params = { id: "doc" }
  return event
}
const sessionCookie = (event) =>
  event.context.dropSessionCookies.find((cookie) => cookie.includes("session_token=")).split(";")[0]
const userRow = (id) => sql.prepare("SELECT id, is_anonymous FROM user WHERE id = ?").get(id)
const authors = () =>
  sql
    .prepare(
      "SELECT author_id AS id, author_name AS name FROM vitehub_comment_threads UNION ALL SELECT author_id, author_name FROM vitehub_comment_messages",
    )
    .all()
    .map((row) => ({ ...row }))

function commentAs(cookie) {
  const body = new FormData()
  body.append("data", JSON.stringify({ kind: "page", selector: "", ox: 0, oy: 0, body: "Like this" }))
  return dropCommentsPost(request("/api/drops/doc/comments", { method: "POST", body, headers: { cookie } }))
}

test("a legacy guest cookie resolves to the same guest, before and after its anonymous user exists", async () => {
  const legacy = await guestIdOf(LEGACY)
  const cookie = `__Host-drop_guest=${LEGACY}`
  assert.equal(await guestOf(request("/", { headers: { cookie } })), legacy)
  assert.equal(userRow(legacy), undefined, "reading signs nobody in")

  const minted = request("/", { headers: { cookie } })
  assert.equal(await guestOf(minted, { mint: true }), legacy)
  assert.equal(userRow(legacy).is_anonymous, 1)
  const session = sessionCookie(minted)
  assert.equal(await guestOf(request("/", { headers: { cookie: session } })), legacy, "the session alone")
  assert.equal(await guestOf(request("/", { headers: { cookie } }), { mint: true }), legacy, "the cookie alone")
  assert.equal(sql.prepare("SELECT count(*) AS n FROM user WHERE is_anonymous = 1").get().n, 1)
})

test("a new guest gets an anonymous session that is no account", async () => {
  const first = request("/")
  const id = await guestOf(first, { mint: true })
  assert.match(id, /^guest:[\da-f]{32}$/)
  assert.equal(userRow(id).is_anonymous, 1)
  assert.ok(!first.context.dropSessionCookies.some((cookie) => cookie.includes("drop_guest=")), "no legacy cookie")

  const back = request("/", { headers: { cookie: sessionCookie(first) } })
  assert.equal(await identify(back), null)
  assert.equal(await guestOf(back), id)
})

test("guests never share an id, and a stranger reaches no guest", async () => {
  const one = request("/")
  const two = request("/")
  const [a, b] = [await guestOf(one, { mint: true }), await guestOf(two, { mint: true })]
  assert.notEqual(a, b)
  assert.equal(await guestOf(request("/", { headers: { cookie: sessionCookie(one) } })), a)
  assert.equal(await guestOf(request("/", { headers: { cookie: sessionCookie(two) } })), b)
  assert.equal(await guestOf(request("/")), null)
  const forged = sessionCookie(one).replace(/=[^.]+/, "=forged")
  assert.equal(await guestOf(request("/", { headers: { cookie: forged } })), null)
})

test.each(["session", "legacy cookie"])("signup with only the %s transfers guest comments", async (source) => {
  insertDrop("doc", { visibility: "public", access: "comment" })
  const legacy = await guestIdOf(LEGACY)
  const minted = request("/", { headers: { cookie: `__Host-drop_guest=${LEGACY}` } })
  await guestOf(minted, { mint: true })
  await commentAs(`__Host-drop_guest=${LEGACY}`)
  const stranger = await guestOf(request("/"), { mint: true })
  await commentAs(sessionCookie(minted))
  assert.deepEqual(
    authors().map((row) => row.id),
    [legacy, legacy, legacy, legacy],
  )

  const signedUp = await state.guestAuth.handler(
    new Request(`${origin}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: source === "session" ? sessionCookie(minted) : `__Host-drop_guest=${LEGACY}`,
      },
      body: JSON.stringify({ email: "ada@example.com", name: "Ada", password: "correct-horse-battery" }),
    }),
  )
  assert.equal(signedUp.status, 200)
  const ada = sql.prepare("SELECT id FROM user WHERE email = 'ada@example.com'").get().id
  assert.deepEqual(authors(), [
    { id: ada, name: "Ada" },
    { id: ada, name: "Ada" },
    { id: ada, name: "Ada" },
    { id: ada, name: "Ada" },
  ])
  assert.equal(userRow(legacy), undefined, "the anonymous user is gone")
  assert.equal(userRow(stranger).is_anonymous, 1, "another guest keeps theirs")
})
