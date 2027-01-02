// The browser extension's notes routes, with Drop's real OAuth provider on the test database: the extension links
// with an access token for /api/review/notes, finds where it can comment, and trades the token for a review session.
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { createCompressor } from "vite-hub/compress"
import { H3Event, toResponse } from "vite-hub/server"
import { mcpOAuth } from "@vite-hub/auth/mcp"
import { beforeEach, test } from "vite-plus/test"
import { insertDrop, migrate, queries, reset, sql, state } from "../cost/harness.mjs"

const { default: schema } = await import("../../server/databases/default/index.ts")
const { dropOAuth, liveNotesGrant } = await import("../../server/utils/oauth-resources.ts")
const { reviewTokens } = await import("../../server/utils/review-tokens.ts")
const { readReviewToken, seal, signReviewToken } = await import("../../server/utils/review.ts")
const { getUsage } = await import("../../server/utils/quotas.ts")
const { listFolder } = await import("../../server/utils/drops.ts")
const { presenceIdentity, presenceOrigin, presenceRoom } = await import("../../server/utils/presence.ts")
const { default: hello } = await import("../../server/api/review/notes/hello.get.ts")
const { default: notesIndex } = await import("../../server/api/review/notes/index/index.get.ts")
const { default: targets } = await import("../../server/api/review/notes/targets.post.ts")
const { default: session } = await import("../../server/api/review/notes/session.post.ts")
const { default: commentsGet } = await import("../../server/api/review/comments.get.ts")
const { default: commentsPost } = await import("../../server/api/review/comments.post.ts")
const { default: presencePost } = await import("../../server/api/review/presence.post.ts")
const { default: promptRefresh } = await import("../../server/api/review/prompt/refresh.post.ts")
const { default: promptGet } = await import("../../server/api/review/prompt.get.ts")
const { default: linkGet } = await import("../../server/api/review/link.get.ts")
const { default: membersOnly } = await import("../../server/middleware/0.2.members-only.ts")
const { default: agentsList } = await import("../../server/api/agents/index.get.ts")
const { default: agentDelete } = await import("../../server/api/agents/[id].delete.ts")
const { findDrop, recordSharedVisit } = await import("../../server/utils/drops/query.ts")
const { permissions } = await import("../../server/utils/drops/access.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")
const { restoreDrop } = await import("../../server/utils/drops/lifecycle.ts")

const DROP = "https://drop.example"
const SITE = "https://app.acme.example.com"
const OTHER = "https://docs.acme.example.com"
const chromeRedirect = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/"
const chromeOrigin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"

migrate()
reset()
state.authSecret = "test-secret"

const auth = betterAuth({
  baseURL: DROP,
  secret: "test-only-secret-at-least-thirty-two-characters",
  database: drizzleAdapter(state.db, { provider: "sqlite", schema: schema.schema }),
  emailAndPassword: { enabled: true },
  plugins: [...mcpOAuth(dropOAuth(DROP)), reviewTokens()],
})
state.auth = auth

const call = (path, { body, form, cookie, from = DROP } = {}) =>
  auth.handler(
    new Request(`${DROP}/api/auth${path}`, {
      method: body || form ? "POST" : "GET",
      headers: {
        origin: from,
        ...(cookie ? { cookie } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
    }),
  )

const signUp = await call("/sign-up/email", {
  body: { name: "Ada", email: "ada@example.com", password: "a-long-local-password" },
})
assert.equal(signUp.status, 200, await signUp.clone().text())
const cookie = signUp.headers
  .getSetCookie()
  .map((value) => value.split(";")[0])
  .join("; ")
const adaId = (await signUp.json()).user.id
const ada = {
  userId: adaId,
  name: "Ada",
  email: "ada@example.com",
  image: null,
  role: "member",
  actorKind: "browser",
  actorName: "Ada",
  teams: {},
}
state.identities = { [adaId]: ada }

const registered = await call("/oauth2/register", {
  from: chromeOrigin,
  body: {
    client_name: "Drop browser extension",
    redirect_uris: [chromeRedirect],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  },
})
assert.equal(registered.status, 201, await registered.clone().text())
const clientId = (await registered.json()).client_id

/** Authorization code + PKCE for `resource`, consented the first time, then exchanged at the token endpoint. */
async function link(resource) {
  const verifier = randomBytes(32).toString("base64url")
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: chromeRedirect,
    scope: "openid profile email offline_access",
    state: "notes",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource,
  })
  let back = new URL((await call(`/oauth2/authorize?${query}`, { cookie })).headers.get("location"), DROP)
  if (back.pathname === "/oauth") {
    const consent = await call("/oauth2/consent", { cookie, body: { accept: true, oauth_query: back.search.slice(1) } })
    assert.equal(consent.status, 200, await consent.clone().text())
    back = new URL((await consent.json()).url)
  }
  const code = back.searchParams.get("code")
  assert.ok(code, back.href)
  const issued = await call("/oauth2/token", {
    from: chromeOrigin,
    form: {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: chromeRedirect,
      resource,
    },
  })
  const body = await issued.json()
  assert.equal(issued.status, 200, JSON.stringify(body))
  refreshTokens[resource] = body.refresh_token
  return body.access_token
}

const refreshTokens = {}
let notesToken = await link(`${DROP}/api/review/notes`)
const mcpToken = await link(`${DROP}/mcp`)

beforeEach(() => {
  sql.exec("DELETE FROM drops; DELETE FROM quota_reservations")
  state.who = null
  state.mode = "personal"
  state.members = ""
  state.quotasEnabled = false
  state.freeKept = 10
  delete state.contentOrigin
})

function request(path, { method = "GET", headers = {}, body, params = {} } = {}) {
  const event = new H3Event(new Request(`${DROP}${path}`, { method, headers, body }))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = params
  return event
}
const bearer = (token = notesToken) => ({ authorization: `Bearer ${token}` })
const post = (path, body, token) =>
  request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(token) },
    body: JSON.stringify(body),
  })
async function answer(handler, event) {
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  return toResponse(value, event)
}
const compressor = createCompressor()
async function reply(handler, event) {
  const response = await compressor.respond(event.req, await answer(handler, event))
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null }
}
const openSession = (body, token) => reply(session, post("/api/review/notes/session", body, token))
const listTargets = (origin, token) => reply(targets, post("/api/review/notes/targets", { origin }, token))
const index = (headers = {}, token) =>
  reply(notesIndex, request("/api/review/notes/index", { headers: { ...bearer(token), ...headers } }))
const count = (where) => sql.prepare(`SELECT count(*) AS n FROM drops WHERE ${where}`).get().n
const writes = () => queries.filter(({ query }) => /^\s*(insert|update|delete)\b/i.test(query)).length

const review = (id, overrides = {}) =>
  insertDrop(id, {
    kind: "site",
    blob_key: null,
    owner_id: adaId,
    filename: "app.acme.example.com",
    site_url: SITE,
    visibility: "private",
    updated_at: Date.now(),
    ...overrides,
  })

test("hello says where this Drop is and what it calls itself, to anyone, with no CORS", async () => {
  const plain = await reply(hello, request("/api/review/notes/hello", { headers: { origin: chromeOrigin } }))
  assert.equal(plain.status, 200)
  assert.deepEqual(plain.body, { drop: DROP, name: "Drop", version: plain.body.version })
  assert.equal(typeof plain.body.version, "string")
  assert.equal(plain.headers.get("access-control-allow-origin"), null)
  state.contentOrigin = "https://*-usercontent.example.net"
  const content = await reply(hello, request("/api/review/notes/hello"))
  assert.equal(content.body.content, "https://*-usercontent.example.net")
  state.members = "ada@example.com"
  for (const route of ["hello", "index", "targets", "session"])
    assert.equal(await membersOnly(request(`/api/review/notes/${route}`)), undefined)
})

test("parallel connects make one notes folder and one notes drop, private and kept without a keep slot", async () => {
  state.mode = "team"
  state.quotasEnabled = true
  state.freeKept = 0
  const results = await Promise.all(
    Array.from({ length: 4 }, () => openSession({ origin: SITE, target: "notes", create: true })),
  )
  for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal(count("role = 'notes-folder'"), 1)
  assert.equal(count("role = 'notes'"), 1)
  const folder = sql.prepare("SELECT * FROM drops WHERE role = 'notes-folder'").get()
  const notes = sql.prepare("SELECT * FROM drops WHERE role = 'notes'").get()
  assert.equal(folder.title, "Browser notes")
  assert.equal(folder.parent_id, null)
  assert.equal(folder.share, "private")
  assert.equal(folder.lifetime, "keep")
  assert.equal(notes.parent_id, folder.id)
  assert.equal(notes.site_url, SITE)
  assert.equal(notes.share, "private")
  const drops = await Promise.all(results.map(({ body }) => readReviewToken(request("/"), body.token)))
  assert.deepEqual([...new Set(drops.map((claims) => claims.d))], [notes.id])
  assert.equal((await getUsage(adaId)).kept.used, 0)
  const { token, expiresAt, origin, title, name } = results[0].body
  assert.deepEqual({ origin, title, name }, { origin: SITE, title: "app.acme.example.com", name: "Ada" })
  assert.ok(expiresAt > Date.now() && expiresAt <= Date.now() + 300_000)
  assert.equal(typeof token, "string")
})

test("each exact origin gets its own notes drop in the same folder", async () => {
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  assert.equal((await openSession({ origin: OTHER, target: "notes", create: true })).status, 200)
  assert.equal(count("role = 'notes-folder'"), 1)
  assert.deepEqual(
    sql
      .prepare("SELECT site_url FROM drops WHERE role = 'notes' ORDER BY site_url")
      .all()
      .map((row) => row.site_url),
    [SITE, OTHER],
  )
})

test("the notes folder names each site's registrable domain, so subdomains sit together", async () => {
  for (const origin of [SITE, OTHER, "https://foo.org", "http://localhost:4000"])
    assert.equal((await openSession({ origin, target: "notes", create: true })).status, 200)
  const folder = await findDrop(sql.prepare("SELECT id FROM drops WHERE role = 'notes-folder'").get().id)
  const children = await listFolder(folder, undefined, { who: ada })
  assert.deepEqual(
    children
      .map(({ title, role, domain }) => ({ title, role, domain }))
      .toSorted((a, b) => a.title.localeCompare(b.title)),
    [
      { title: "app.acme.example.com", role: "notes", domain: "example.com" },
      { title: "docs.acme.example.com", role: "notes", domain: "example.com" },
      { title: "foo.org", role: "notes", domain: "foo.org" },
      { title: "localhost:4000", role: "notes", domain: "localhost" },
    ],
  )
  assert.equal(folder.role, "notes-folder")
})

test("without create, missing notes answer 404 and make nothing", async () => {
  const missing = await openSession({ origin: SITE, target: "notes" })
  assert.equal(missing.status, 404)
  assert.equal(count("1"), 0)
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  assert.equal((await openSession({ origin: SITE, target: "notes" })).status, 200)
  const refused = await openSession({ origin: SITE, target: "site", create: true })
  assert.equal(refused.status, 400)
})

test("targets lists the reviews covering the page first, then notes, and writes nothing", async () => {
  review("site", { title: "Acme app" })
  insertDrop("elsewhere", { kind: "site", blob_key: null, owner_id: adaId, site_url: OTHER, visibility: "private" })
  insertDrop("hidden", { kind: "site", blob_key: null, site_url: SITE, visibility: "private" })
  const before = writes()
  const listed = await listTargets(SITE)
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.body.targets, [
    { id: "site", name: "Acme app", access: "private" },
    { id: "notes", name: "Browser notes", access: "private" },
  ])
  assert.equal(writes(), before)
  assert.equal(count("role IS NOT NULL"), 0)
})

test("targets and session refuse patterns, non-web origins and Drop's own pages", async () => {
  state.contentOrigin = "https://usercontent.example.net"
  for (const origin of [
    "https://*.acme.example.com",
    "chrome-extension://abc",
    `${SITE}/path`,
    DROP,
    "https://usercontent.example.net",
  ]) {
    assert.equal((await listTargets(origin)).status, 400, origin)
    assert.equal((await openSession({ origin, target: "notes", create: true })).status, 400, origin)
  }
  assert.equal(count("1"), 0)
})

test("a review session opens on a review the person may comment on, never someone else's notes", async () => {
  review("site")
  const opened = await openSession({ origin: SITE, target: "site" })
  assert.equal(opened.status, 200)
  const claims = await readReviewToken(request("/"), opened.body.token)
  assert.equal(claims.d, "site")
  assert.equal(claims.x, 1)
  assert.equal((await openSession({ origin: OTHER, target: "site" })).status, 404)
  insertDrop("theirs", { kind: "site", blob_key: null, site_url: SITE, visibility: "team" })
  state.mode = "team"
  assert.equal((await openSession({ origin: SITE, target: "theirs" })).status, 200)
  insertDrop("their-notes", { kind: "site", blob_key: null, site_url: SITE, visibility: "team", role: "notes" })
  assert.equal((await openSession({ origin: SITE, target: "their-notes" })).status, 404)
})

test("the extension's review session is an OAuth token for the review API only, with no scopes", async () => {
  review("site")
  const { token, expiresAt } = (await openSession({ origin: SITE, target: "site" })).body
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())
  assert.equal(claims.aud, `${DROP}/api/review`)
  assert.equal(claims.azp, clientId)
  assert.equal(claims.sub, adaId)
  assert.equal(claims.scope, "")
  assert.deepEqual(claims.drop_review, { d: "site", n: "Ada", o: SITE, grant: claims.drop_review.grant })
  assert.equal(expiresAt, claims.exp * 1000)
  assert.equal((await listTargets(SITE, token)).status, 401, "it isn't a notes token")
  const comments = (bearerToken) =>
    answer(commentsGet, request("/api/review/comments?page=/", { headers: bearer(bearerToken) }))
  assert.equal((await comments(token)).status, 200)
  assert.equal((await comments(notesToken)).status, 401, "a notes token isn't a review session")
  assert.equal((await comments(mcpToken)).status, 401)
  assert.equal(await readReviewToken(request("/"), token, expiresAt), null, "expired")
  const [head, body, signature] = token.split(".")
  const forged = { ...claims, drop_review: { ...claims.drop_review, d: "other" } }
  const swapped = `${head}.${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${signature}`
  assert.equal(await readReviewToken(request("/"), swapped), null, "a changed claim")
  const altered = (signature[0] === "A" ? "B" : "A") + signature.slice(1)
  assert.equal(await readReviewToken(request("/"), `${head}.${body}.${altered}`), null)
})

test("sealed extension sessions minted before the OAuth tokens are rejected", async () => {
  review("site")
  const grant = await liveNotesGrant(request("/"), adaId, { clientId })
  const old = (e, extra = {}) =>
    seal(request("/"), "token", { d: "site", u: adaId, n: "Ada", o: SITE, e, x: 1, grant, ...extra })
  const token = await old(Date.now() + 300_000)
  assert.equal(await readReviewToken(request("/"), token), null)
  const comments = (bearerToken) =>
    answer(commentsGet, request("/api/review/comments?page=/", { headers: bearer(bearerToken) }))
  assert.equal((await comments(token)).status, 401)
  assert.equal((await comments(await old(Date.now() + 300_000, { grant: "gone" }))).status, 401, "revoked grant")
})

test("a review in a team folder takes comments from a teammate's extension", async () => {
  state.teams = true
  sql.exec(`INSERT OR IGNORE INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme');
    INSERT OR IGNORE INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com');
    INSERT OR IGNORE INTO member (id, organization_id, user_id, role) VALUES ('m-ada', 'acme', '${adaId}', 'member')`)
  state.identities[adaId] = { ...ada, teams: { acme: "member" } }
  insertDrop("team", {
    kind: "folder",
    filename: "team",
    blob_key: null,
    share: "team",
    team_folder: 1,
    team_id: "acme",
  })
  review("teams-site", { owner_id: "mate", parent_id: "team", visibility: "team", share: "team" })
  try {
    const opened = await openSession({ origin: SITE, target: "teams-site" })
    assert.equal(opened.status, 200, JSON.stringify(opened.body))
    const listed = await answer(
      commentsGet,
      request("/api/review/comments?page=/", { headers: { authorization: `Bearer ${opened.body.token}` } }),
    )
    assert.equal(listed.status, 200)
  } finally {
    state.identities[adaId] = ada
    state.teams = false
    sql.exec("DELETE FROM member WHERE id = 'm-ada'")
  }
})

test("index lists notes origins and commentable reviews, answers 304 to its ETag, and writes nothing", async () => {
  review("site")
  review("pattern", { site_url: "https://*.preview.acme.example.com" })
  insertDrop("hidden", { kind: "site", blob_key: null, site_url: "https://hidden.example.com", visibility: "private" })
  assert.equal((await openSession({ origin: OTHER, target: "notes", create: true })).status, 200)
  const before = writes()
  const first = await index()
  assert.equal(first.status, 200)
  assert.deepEqual(first.body, {
    origins: ["https://*.preview.acme.example.com", SITE, OTHER],
    wholePageComments: true,
  })
  const etag = first.headers.get("etag")
  assert.match(etag, /^W\/"[^"]+"$/)
  assert.match(first.headers.get("cache-control"), /no-cache/)
  const again = await index({ "if-none-match": etag })
  assert.equal(again.status, 304)
  assert.equal(again.body, null)
  assert.equal(again.headers.get("cache-control"), "private, no-cache")
  assert.equal(again.headers.get("etag"), etag)
  assert.equal(writes(), before)
  review("later", { site_url: "https://later.example.com" })
  assert.equal((await index({ "if-none-match": etag })).status, 200)
})

test("a personal public link only appears in another user's extension after a visit", async () => {
  review("unlisted", { owner_id: "owner", share: "public" })
  const ids = async () => (await listTargets(SITE)).body.targets.map(({ id }) => id)
  assert.deepEqual((await index()).body.origins, [])
  assert.deepEqual(await ids(), ["notes"])
  await recordSharedVisit(await findDrop("unlisted"), ada)
  assert.deepEqual((await index()).body.origins, [SITE])
  assert.deepEqual(await ids(), ["unlisted", "notes"])
})

test("notes routes take only notes tokens, and a notes token opens nothing else", async () => {
  for (const token of [mcpToken, "not-a-token", ""]) {
    assert.equal((await index({}, token)).status, 401)
    assert.equal((await listTargets(SITE, token)).status, 401)
    assert.equal((await openSession({ origin: SITE, target: "notes", create: true }, token)).status, 401)
  }
  assert.equal(count("1"), 0)
  const dist = "node_modules/@vite-hub/auth/dist"
  const chunk = readdirSync(dist).find((name) => /^mcp-token-[\w-]+\.js$/.test(name))
  const { verifyAppAccessToken } = Object.values(await import(pathToFileURL(join(dist, chunk)).href)).find(
    (value) => typeof value?.verifyAppAccessToken === "function",
  )
  for (const path of ["/mcp", "/api/drops", "/api/me"]) {
    const [error] = await verifyAppAccessToken(notesToken, DROP, new URL(`${DROP}${path}`), auth)
    assert.equal(error?.data?.reason, "wrong_resource", path)
  }
  const [mcpError] = await verifyAppAccessToken(mcpToken, DROP, new URL(`${DROP}/mcp`), auth)
  assert.equal(mcpError, undefined)
})

test("an extension's review token works with no Origin or its own, and gets no CORS headers", async () => {
  review("site", { visibility: "private" })
  const { token } = (await openSession({ origin: SITE, target: "site" })).body
  for (const headers of [{}, { origin: chromeOrigin }, { origin: SITE }]) {
    const listed = await answer(
      commentsGet,
      request("/api/review/comments?page=/", { headers: { ...headers, authorization: `Bearer ${token}` } }),
    )
    assert.equal(listed.status, 200, JSON.stringify(headers))
    assert.equal(listed.headers.get("access-control-allow-origin"), null)
  }
  const ticket = await reply(
    presencePost,
    request("/api/review/presence", { method: "POST", headers: { authorization: `Bearer ${token}` } }),
  )
  assert.equal(ticket.status, 200, JSON.stringify(ticket.body))
  const room = await presenceRoom(request("/"), { id: "site" })
  assert.equal(ticket.body.room, room)
  for (const origin of [chromeOrigin, SITE, "https://elsewhere.example.com"]) {
    const socket = () =>
      request(`/_vitehub/realtime/presence/${room}?ticket=${encodeURIComponent(ticket.body.ticket)}`, {
        headers: { origin, upgrade: "websocket" },
      })
    const made = socket()
    assert.equal(await presenceOrigin(made, made.req, origin), true, origin)
    assert.deepEqual(await presenceIdentity(made, made.req), { id: adaId, name: "Ada" })
  }
})

test("a review token without the extension claim still needs its page's Origin, as before", async () => {
  review("site")
  const { token } = await signReviewToken(request("/"), { d: "site", u: adaId, n: "Ada", o: SITE })
  assert.equal((await readReviewToken(request("/"), token)).x, undefined)
  const get = (headers) =>
    answer(
      commentsGet,
      request("/api/review/comments?page=/", { headers: { ...headers, authorization: `Bearer ${token}` } }),
    )
  const own = await get({ origin: SITE })
  assert.equal(own.status, 200)
  assert.equal(own.headers.get("access-control-allow-origin"), SITE)
  assert.equal((await get({})).status, 401)
  assert.equal((await get({ origin: chromeOrigin })).status, 401)
  const ticket = await reply(
    presencePost,
    request("/api/review/presence", { method: "POST", headers: { origin: SITE, authorization: `Bearer ${token}` } }),
  )
  assert.equal(ticket.status, 200)
  const room = await presenceRoom(request("/"), { id: "site" })
  const socket = (origin) =>
    request(`/_vitehub/realtime/presence/${room}?ticket=${encodeURIComponent(ticket.body.ticket)}`, {
      headers: { origin, upgrade: "websocket" },
    })
  const fromSite = socket(SITE)
  assert.equal(await presenceOrigin(fromSite, fromSite.req, SITE), true)
  const fromExtension = socket(chromeOrigin)
  assert.equal(await presenceOrigin(fromExtension, fromExtension.req, chromeOrigin), false)
  const expires = (await readReviewToken(request("/"), token)).e
  assert.ok(expires > Date.now() + 3_600_000, "A page's own review token keeps its 12 hours")
})

test("Copy prompt in the extension gets the prompt with its own token, and a page's token never does", async () => {
  review("site")
  const { token } = (await openSession({ origin: SITE, target: "site" })).body
  const prompt = (bearerToken, headers = {}) =>
    reply(promptGet, request("/api/review/prompt", { headers: { ...headers, authorization: `Bearer ${bearerToken}` } }))
  assert.deepEqual(await prompt(token).then(({ status, body }) => ({ status, body })), {
    status: 200,
    body: { prompt: null },
  })
  const form = new FormData()
  form.append(
    "data",
    JSON.stringify({
      body: "Make the button bigger",
      page: "/pricing",
      selector: "main > button",
      ox: 100,
      oy: 200,
      ow: 300,
      oh: 150,
      viewport: { width: 1440, height: 900 },
    }),
  )
  const sent = await answer(
    commentsPost,
    request("/api/review/comments", { method: "POST", headers: bearer(token), body: form }),
  )
  assert.equal(sent.status, 200, await sent.clone().text())
  const copied = await prompt(token)
  assert.equal(copied.status, 200)
  assert.equal(copied.body.prompt, "https://drop.example/d/site/site?threads=1")
  const selected = (n) => reply(promptGet, request(`/api/review/prompt?comment=${n}`, { headers: bearer(token) }))
  assert.deepEqual((await selected(1)).body, {
    comment: 1,
    prompt: "https://drop.example/d/site/site?path=%2Fpricing&comment=1",
  })
  assert.equal((await selected(2)).body.prompt, null)
  assert.equal((await selected("bad")).status, 400)
  assert.equal(copied.headers.get("access-control-allow-origin"), null)
  const page = (await signReviewToken(request("/"), { d: "site", u: adaId, n: "Ada", o: SITE })).token
  const refused = await prompt(page, { origin: SITE })
  assert.equal(refused.status, 403, "the prompt carries the drop's link, which the page never learns")
  assert.equal(refused.body.prompt, undefined)
  const collect = (headers) =>
    reply(promptRefresh, request("/api/review/prompt/refresh?format=markdown", { method: "POST", headers }))
  assert.equal((await collect({ origin: SITE, ...bearer(page) })).status, 403)
  form.set("data", JSON.stringify({ ...JSON.parse(form.get("data")), page: "/cart", body: "Show the total" }))
  form.append(
    "screenshot",
    new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13])]),
    "screenshot",
  )
  const second = await answer(
    commentsPost,
    request("/api/review/comments", { method: "POST", headers: bearer(token), body: form }),
  )
  assert.equal(second.status, 200, await second.clone().text())
  const { body } = await collect(bearer(token))
  assert.ok(body.comments.includes(SITE))
  assert.match(
    body.comments,
    /main > button.*Page: \/pricing.*Make the button bigger.*Page: \/cart.*Show the total.*Screenshot: https:\/\/drop\.example\/f\//s,
  )
  state.members = "ada@example.com"
  assert.equal(await membersOnly(request("/api/review/prompt")), undefined)
  assert.equal(await membersOnly(request("/api/review/prompt/refresh?format=markdown", { method: "POST" })), undefined)
})

test("Copy link in the extension gets the review's link with its own token, and a page's token never does", async () => {
  review("site")
  const { token } = (await openSession({ origin: SITE, target: "site" })).body
  const link = (query, headers = bearer(token)) => reply(linkGet, request(`/api/review/link${query}`, { headers }))
  assert.equal((await link("")).body.link, "https://drop.example/d/site/site")
  assert.equal(
    (await link("?path=%2Fpricing%3Fplan%3Dpro%23top&comment=1&reply=r1")).body.link,
    "https://drop.example/d/site/site?path=%2Fpricing%3Fplan%3Dpro%23top&comment=1&reply=r1",
  )
  assert.equal((await link("?comment=bad")).status, 400)
  assert.equal((await link("?path=.elsewhere.example")).status, 400)
  const page = (await signReviewToken(request("/"), { d: "site", u: adaId, n: "Ada", o: SITE })).token
  const refused = await link("", { origin: SITE, authorization: `Bearer ${page}` })
  assert.equal(refused.status, 403)
  assert.equal(refused.body.link, undefined)
})

test("Connected agents names the extension, and disconnecting it ends its notes access at once", async () => {
  state.who = ada
  const listed = await agentsList(request("/api/agents"))
  const extension = listed.find((row) => row.name === "Browser extension")
  assert.ok(extension, JSON.stringify(listed))
  assert.equal(extension.extension, true)
  assert.equal((await listTargets(SITE)).status, 200)
  review("site")
  const { token } = (await openSession({ origin: SITE, target: "site" })).body
  const headers = bearer(token)
  const comments = () => answer(commentsGet, request("/api/review/comments?page=/", { headers }))
  assert.equal((await comments()).status, 200)
  assert.deepEqual(
    await agentDelete(request(`/api/agents/${extension.id}`, { method: "DELETE", params: { id: extension.id } })),
    { ok: true },
  )
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 401)
  assert.equal((await index()).status, 401)
  assert.equal((await comments()).status, 401)
  assert.equal((await answer(commentsPost, request("/api/review/comments", { method: "POST", headers }))).status, 401)
  assert.equal(count("role IS NOT NULL"), 0)
  notesToken = await link(`${DROP}/api/review/notes`)
  assert.equal((await listTargets(SITE)).status, 200)
})

test("unlinking in the extension also ends previously issued review and presence sessions", async () => {
  state.who = ada
  assert.equal((await listTargets(SITE)).status, 200)
  review("site")
  const { token } = (await openSession({ origin: SITE, target: "site" })).body
  const headers = bearer(token)
  const comments = () => answer(commentsGet, request("/api/review/comments?page=/", { headers }))
  const ticket = await reply(presencePost, request("/api/review/presence", { method: "POST", headers }))
  assert.equal(ticket.status, 200)
  const presence = () => {
    const event = request(
      `/_vitehub/realtime/presence/${ticket.body.room}?ticket=${encodeURIComponent(ticket.body.ticket)}`,
    )
    return presenceIdentity(event, event.req)
  }
  assert.equal((await comments()).status, 200)
  assert.deepEqual(await presence(), { id: adaId, name: "Ada" })
  const revoked = await call("/oauth2/revoke", {
    from: chromeOrigin,
    form: { token: refreshTokens[`${DROP}/api/review/notes`], token_type_hint: "refresh_token", client_id: clientId },
  })
  assert.equal(revoked.status, 200, await revoked.clone().text())
  assert.equal((await listTargets(SITE)).status, 401)
  assert.equal((await index()).status, 401)
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 401)
  assert.equal((await comments()).status, 401)
  assert.equal((await answer(commentsPost, request("/api/review/comments", { method: "POST", headers }))).status, 401)
  assert.equal(await presence(), null)
  notesToken = await link(`${DROP}/api/review/notes`)
  assert.equal((await listTargets(SITE)).status, 200)
  assert.equal((await comments()).status, 401, "relinking must not revive a session from the old grant")
})

test("private notes cannot be shared or moved into public folders", async () => {
  state.who = ada
  insertDrop("public-folder", { kind: "folder", blob_key: null, owner_id: adaId, visibility: "public" })
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  const folder = sql.prepare("SELECT id FROM drops WHERE role = 'notes-folder'").get().id
  const note = sql.prepare("SELECT id FROM drops WHERE role = 'notes'").get().id
  for (const id of [folder, note]) {
    const drop = await findDrop(id)
    await assert.rejects(() => updateDrop(drop, ada, { folder: "public-folder" }), { status: 400 })
    await assert.rejects(() => updateDrop(drop, ada, { share: "public" }), { status: 400 })
  }
  assert.equal((await openSession({ origin: OTHER, target: "notes", create: true })).status, 200)
  for (const { id } of sql.prepare("SELECT id FROM drops WHERE role IS NOT NULL").all())
    assert.equal(permissions(await findDrop(id), null).view, false)
})

test("ordinary reviews keep direct sharing inside Browser notes", async () => {
  state.who = ada
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  const folder = sql.prepare("SELECT id FROM drops WHERE role = 'notes-folder'").get().id
  review("already-public", { visibility: "public" })
  review("newly-public")
  for (const id of ["already-public", "newly-public"]) {
    await updateDrop(await findDrop(id), ada, { folder })
    if (id === "newly-public") await updateDrop(await findDrop(id), ada, { share: "public" })
    const drop = await findDrop(id)
    assert.equal(drop.parentId, folder)
    assert.equal(drop.share, id === "already-public" ? "public_comment" : "public")
    assert.equal(permissions(drop, null).view, true)
  }
  assert.equal(permissions(await findDrop(folder), null).view, false)
})

test("targets finds an older review behind 1,000 inaccessible candidates within the query budget", async () => {
  review("mine", { updated_at: 100 })
  insertDrop("private-folder", { kind: "folder", blob_key: null, owner_id: "another-owner", visibility: "private" })
  for (let i = 0; i < 1_000; i++)
    review(`theirs-${i}`, { owner_id: "another-owner", parent_id: "private-folder", updated_at: 200 })
  assert.deepEqual((await index()).body.origins, [SITE])
  const before = queries.length
  assert.deepEqual(
    (await listTargets(SITE)).body.targets.map(({ id }) => id),
    ["mine", "notes"],
  )
  const used = queries.length - before
  assert.ok(used <= 15, `targets issued ${used} queries`)
})

test("index lists every review you can comment on, past the first page, and skips others' private ones", async () => {
  state.who = ada
  const mine = Array.from({ length: 620 }, (_, i) => `https://s${String(i).padStart(3, "0")}.example.com`)
  for (const [i, url] of mine.entries()) review(`mine-${i}`, { site_url: url, filename: new URL(url).host })
  for (let i = 0; i < 40; i++)
    insertDrop(`theirs-${i}`, {
      kind: "site",
      blob_key: null,
      site_url: `https://t${i}.example.com`,
      visibility: "private",
    })
  const listed = await index()
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.body.origins, mine)
})

test("restoring notes or a notes folder that a newer one replaced says so and changes nothing", async () => {
  state.who = ada
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  const first = sql.prepare("SELECT id FROM drops WHERE role = 'notes'").get().id
  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = ?").run(Date.now(), first)
  assert.equal((await openSession({ origin: SITE, target: "notes", create: true })).status, 200)
  const refused = await restoreDrop(await findDrop(first)).catch((error) => error)
  assert.equal(refused.status, 409)
  assert.match(refused.statusText, /already have Browser notes for this site/)
  assert.equal(count(`id = '${first}' AND trashed_at IS NOT NULL AND role = 'notes'`), 1)

  sql.prepare("UPDATE drops SET trashed_at = ? WHERE role = 'notes' AND id != ?").run(Date.now(), first)
  await restoreDrop(await findDrop(first))
  assert.equal(count(`id = '${first}' AND trashed_at IS NULL AND role = 'notes'`), 1)

  const folder = sql.prepare("SELECT id FROM drops WHERE role = 'notes-folder'").get().id
  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = ?").run(Date.now(), folder)
  assert.equal((await openSession({ origin: OTHER, target: "notes", create: true })).status, 200)
  const again = await restoreDrop(await findDrop(folder)).catch((error) => error)
  assert.equal(again.status, 409)
  assert.match(again.statusText, /already have a Browser notes folder/)
  assert.equal(count("role = 'notes-folder' AND trashed_at IS NULL"), 1)
})
