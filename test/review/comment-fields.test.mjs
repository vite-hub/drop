// A team's comment fields (server/utils/comment-fields.ts): who sets the schema, what it may hold, and what a new
// thread on the team's site reviews has to carry.
import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, migrate, reset, sql, state, threads, who } from "../cost/harness.mjs"

const { commentFieldsFor, readTeamCommentFields, setTeamCommentFields } =
  await import("../../server/utils/comment-fields.ts")
const { signReviewToken } = await import("../../server/utils/review.ts")
const { notesTargets } = await import("../../server/utils/notes.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { default: fieldsGet } = await import("../../server/api/review/fields.get.ts")
const { default: commentsPost } = await import("../../server/api/review/comments.post.ts")
const { default: commentsGet } = await import("../../server/api/review/comments.get.ts")
const { default: threadReply } = await import("../../server/api/review/comments/[n]/replies.post.ts")
const { default: dropCommentsGet } = await import("../../server/api/drops/[id]/comments.get.ts")
const { default: dropCommentsPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: embeddedPost } = await import("../../server/api/drops/[id]/review.post.ts")

const SITE = "https://app.acme.example.com"
const schema = {
  type: "object",
  required: ["importance"],
  properties: {
    importance: { type: "integer", title: "Importance", minimum: 1, maximum: 5 },
    customer: { type: "string", title: "Customer" },
    area: { type: "string", title: "Area", enum: ["Billing", "Search"] },
    blocking: { type: "boolean", title: "Blocking" },
  },
}

migrate()
const ada = { ...who, userId: "ada", name: "Ada", email: "ada@example.com", actorName: "Ada", teams: { acme: "owner" } }
const member = { ...ada, teams: { acme: "member" } }
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM comment_field_schemas; DELETE FROM member; DELETE FROM organization")
  state.authSecret = "test-secret"
  state.teams = true
  state.commentFieldScope = ""
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com')").run()
  sql.prepare("INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme')").run()
  sql.prepare("INSERT INTO member (id, organization_id, user_id, role) VALUES ('m', 'acme', 'ada', 'owner')").run()
  state.identities = { ada }
  state.who = ada
  insertDrop("team", { kind: "folder", blob_key: null, owner_id: "ada", team_id: "acme", team_folder: 1 })
  insertDrop("site", {
    kind: "site",
    blob_key: null,
    filename: "app.acme.example.com",
    site_url: SITE,
    owner_id: "ada",
    parent_id: "team",
  })
})

function request(path, { method = "GET", headers = {}, body, id = "site", params = {} } = {}) {
  const event = new H3Event(new Request(`https://drop.example${path}`, { method, headers, body }))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id, ...params }
  return event
}
async function answer(handler, event) {
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  const response = await toResponse(value, event)
  return { status: response.status, body: JSON.parse(await response.text()) }
}
const headers = async () => {
  const { token } = await signReviewToken(request("/"), { d: "site", u: "ada", n: "Ada", o: SITE })
  return { origin: SITE, authorization: `Bearer ${token}` }
}
async function comment(data) {
  const form = new FormData()
  form.append("data", JSON.stringify({ kind: "page", page: "/pricing", body: "The total is wrong", ...data }))
  return answer(commentsPost, request("/api/review/comments", { method: "POST", headers: await headers(), body: form }))
}
const json = (path, body, handler) =>
  answer(
    handler,
    request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  )
const save = (input = schema, person = ada) => setTeamCommentFields(request("/"), person, "acme", input)

test("owners and admins set the schema, members read it, and nobody outside the team sees it", async () => {
  assert.deepEqual(await readTeamCommentFields(request("/"), member, "acme"), { schema: null })
  await assert.rejects(save(schema, member), { status: 403 })
  await assert.rejects(save(schema, { ...member, actorKind: "agent" }), { status: 403 })
  assert.deepEqual(await save(schema, { ...ada, actorKind: "agent", actorName: "Claude Code" }), { schema })
  assert.deepEqual(await save(null, { ...ada, actorKind: "agent", actorName: "Claude Code" }), { schema: null })
  assert.deepEqual(await save(), { schema })
  assert.deepEqual(await readTeamCommentFields(request("/"), member, "acme"), { schema })
  await assert.rejects(readTeamCommentFields(request("/"), { ...ada, teams: {} }, "acme"), { status: 404 })
  assert.deepEqual(await save(null), { schema: null })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM comment_field_schemas").get().n, 0)
})

test("a team Drop has one schema, set by its admins, for every site review", async () => {
  Object.assign(state, { mode: "team", teams: false })
  sql.prepare("UPDATE drops SET team_id = NULL WHERE id = 'team'").run()
  insertDrop("loose", { kind: "site", blob_key: null, site_url: SITE, owner_id: "ada" })
  const admin = { ...ada, role: "admin", teams: {} }
  const person = { ...ada, role: "member", teams: {} }
  const set = (who, team = "drop", input = schema) => setTeamCommentFields(request("/"), who, team, input)
  await assert.rejects(set(person), { status: 403 })
  await assert.rejects(set(admin, "acme"), { status: 403 })
  assert.deepEqual(await set({ ...admin, actorKind: "agent", actorName: "Claude Code" }), { schema })
  assert.deepEqual(await readTeamCommentFields(request("/"), person, "drop"), { schema })
  await assert.rejects(readTeamCommentFields(request("/"), person, "acme"), { status: 404 })
  for (const id of ["site", "loose"]) assert.deepEqual(await commentFieldsFor(await findDrop(id)), schema)
  insertDrop("notes", { kind: "site", blob_key: null, site_url: SITE, owner_id: "ada", role: "notes" })
  assert.equal(await commentFieldsFor(await findDrop("notes")), null)
  const refused = await comment({})
  assert.equal(refused.status, 400)
  assert.match(refused.body.message, /importance/)
  assert.equal((await comment({ fields: { importance: 4 } })).status, 200)
  assert.deepEqual(await set(admin, "drop", null), { schema: null })
  assert.equal((await comment({})).status, 200)
})

test("a team Drop can ask for fields only on the chosen reviews and folders", async () => {
  Object.assign(state, { mode: "team", teams: false, commentFieldScope: "other" })
  await setTeamCommentFields(request("/"), { ...ada, role: "admin" }, "drop", schema)
  assert.equal((await notesTargets(ada, SITE, request("/")))[0].fields, undefined)
  assert.equal((await answer(fieldsGet, request("/api/review/fields", { headers: await headers() }))).body.schema, null)
  assert.equal((await comment({})).status, 200)

  state.commentFieldScope = "other, team"
  assert.deepEqual((await notesTargets(ada, SITE, request("/")))[0].fields, schema)
  assert.equal((await comment({})).status, 400)
  state.commentFieldScope = "site"
  assert.deepEqual(await commentFieldsFor(await findDrop("site")), schema)
})

test("a wildcard review only asks for fields on matching preview origins", async () => {
  Object.assign(state, {
    mode: "team",
    teams: false,
    commentFieldScope: "other, https://pr([0-9]{1,3})-:name.example.com, extra",
  })
  await setTeamCommentFields(request("/"), { ...ada, role: "admin" }, "drop", schema)
  sql.prepare("UPDATE drops SET site_url = 'https://*.example.com', team_id = NULL WHERE id = 'site'").run()
  for (const [label, expected] of [
    ["pr42-shop", schema],
    ["api-pr42-shop", null],
    ["pr1234-shop", null],
    ["docs", null],
  ]) {
    const origin = `https://${label}.example.com`
    const { token } = await signReviewToken(request("/"), { d: "site", u: "ada", n: "Ada", o: origin })
    const headers = { origin, authorization: `Bearer ${token}` }
    assert.equal(Boolean((await notesTargets(ada, origin, request("/")))[0].fields), Boolean(expected))
    assert.deepEqual((await answer(fieldsGet, request("/api/review/fields", { headers }))).body.schema, expected)
    const form = new FormData()
    form.append("data", JSON.stringify({ kind: "page", page: "/pricing", body: "Wrong total" }))
    const result = await answer(commentsPost, request("/api/review/comments", { method: "POST", headers, body: form }))
    assert.equal(result.status, expected ? 400 : 200)
  }
})

test("only a flat schema of the supported fields is stored", async () => {
  const one = (property, rest = {}) => ({ type: "object", properties: { field: property }, ...rest })
  const many = (count) => ({
    type: "object",
    properties: Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, { type: "boolean", title: "F" }])),
  })
  for (const [input, message] of [
    [one({ type: "object", title: "Nested" }), /string, integer, number or boolean/],
    [one({ type: "array", title: "List" }), /string, integer, number or boolean/],
    [one({ type: "string", title: "Text", pattern: "a+" }), /pattern/],
    [one({ type: "string" }), /title/],
    [one({ type: "string", title: "Pick", enum: Array.from({ length: 51 }, (_, i) => `o${i}`) }), /50/],
    [one({ type: "integer", title: "Range", minimum: 5, maximum: 1 }), /minimum/],
    [one({ type: "boolean", title: "On" }, { required: ["other"] }), /required must be a field/],
    [many(0), /field/],
    [many(9), /8/],
    ["importance", /schema takes type/],
  ])
    await assert.rejects(
      save(input),
      (error) => error.status === 400 && message.test(error.statusText),
      JSON.stringify(input),
    )
  assert.equal(await commentFieldsFor(await findDrop("site")), null)
  assert.deepEqual(await save(many(8)), { schema: many(8) })
})

test("a new thread needs the required fields, with values the schema accepts", async () => {
  await save()
  for (const [fields, message] of [
    [undefined, "Importance (importance) is required."],
    [{ customer: "Initech" }, "Importance (importance) is required."],
    [{ importance: 9 }, /^Importance \(importance\): /],
    [{ importance: 2.5 }, /^Importance \(importance\): /],
    [{ importance: "4" }, /^Importance \(importance\): /],
    [{ importance: 4, area: "Login" }, /^Area \(area\): /],
    [{ importance: 4, blocking: "yes" }, /^Blocking \(blocking\): /],
  ]) {
    const refused = await comment({ fields })
    assert.equal(refused.status, 400, JSON.stringify(fields))
    if (typeof message === "string") assert.equal(refused.body.message, message)
    else assert.match(refused.body.message, message)
  }
  assert.equal(threads().length, 0)
})

test("values are stored on the thread and read back, without keys the schema doesn't name", async () => {
  await save()
  const fields = { importance: 4, customer: " Initech ", area: "Search", blocking: false }
  assert.equal((await comment({ fields: { ...fields, other: "dropped" } })).status, 200)
  const [row] = threads()
  const stored = Object.fromEntries(Object.entries(row.metadata).filter(([key]) => key.startsWith("field.")))
  const expected = { ...fields, customer: "Initech" }
  assert.deepEqual(stored, {
    "field.importance": 4,
    "field.customer": "Initech",
    "field.area": "Search",
    "field.blocking": false,
  })
  const script = await answer(
    commentsGet,
    request("/api/review/comments?page=%2Fpricing", { headers: await headers() }),
  )
  assert.deepEqual(script.body.threads[0].fields, expected)
  const viewer = await answer(dropCommentsGet, request("/api/drops/site/comments"))
  assert.deepEqual(viewer.body[0].fields, expected)
})

test("both composers in Drop are held to the schema", async () => {
  await save()
  const page = { kind: "page", selector: "", ox: 0, oy: 0, page: `${SITE}/pricing`, body: "Too slow" }
  assert.equal((await json("/api/drops/site/comments", page, dropCommentsPost)).status, 400)
  const posted = await json("/api/drops/site/comments", { ...page, fields: { importance: 2 } }, dropCommentsPost)
  assert.equal(posted.status, 200, JSON.stringify(posted))
  assert.equal(threads()[0].metadata["field.importance"], 2)

  const area = async (fields) => {
    const form = new FormData()
    form.append(
      "data",
      JSON.stringify({
        body: "Overlaps",
        page: "/pricing",
        ox: 1,
        oy: 2,
        ow: 3,
        oh: 4,
        viewport: { width: 1280, height: 720 },
        fields,
      }),
    )
    return answer(
      embeddedPost,
      request(`/api/drops/site/review?origin=${encodeURIComponent(SITE)}`, { method: "POST", body: form }),
    )
  }
  assert.equal((await area(undefined)).status, 400)
  assert.equal((await area({ importance: 3 })).status, 200)
  assert.equal(threads().at(-1).metadata["field.importance"], 3)
})

test("agents' comments and replies don't have fields", async () => {
  await save()
  state.who = { ...ada, actorKind: "agent", actorName: "Claude Code" }
  state.identities = { ada: state.who }
  const sent = await json(
    "/api/drops/site/comments",
    { kind: "page", selector: "", ox: 0, oy: 0, page: `${SITE}/pricing`, body: "Found a broken link" },
    dropCommentsPost,
  )
  assert.equal(sent.status, 200)
  assert.equal(sent.body.fields, undefined)
  state.who = ada
  state.identities = { ada }
  const reply = await answer(
    threadReply,
    request("/api/review/comments/1/replies", {
      method: "POST",
      headers: { ...(await headers()), "content-type": "application/json" },
      body: JSON.stringify({ body: "Looking" }),
      params: { n: "1" },
    }),
  )
  assert.equal(reply.status, 200)
})

test("without a schema, or with teams off, comments are as before", async () => {
  const plain = await comment({ fields: { importance: 4 } })
  assert.equal(plain.status, 200)
  assert.deepEqual(
    Object.keys(threads()[0].metadata).filter((key) => key.startsWith("field.")),
    [],
  )
  await save()
  state.teams = false
  assert.equal(await commentFieldsFor(await findDrop("site")), null)
  assert.equal((await comment({})).status, 200)
})

test("composers get the schema with the review token and with the extension's targets", async () => {
  assert.equal((await answer(fieldsGet, request("/api/review/fields"))).status, 401)
  const read = async () => answer(fieldsGet, request("/api/review/fields", { headers: await headers() }))
  assert.deepEqual((await read()).body, { schema: null })
  assert.deepEqual(await notesTargets(ada, SITE, request("/")), [
    { id: "site", name: "site", access: "public_comment" },
    { id: "notes", name: "Browser notes", access: "private" },
  ])
  await save()
  assert.deepEqual((await read()).body, { schema })
  assert.deepEqual((await notesTargets(ada, SITE, request("/")))[0].fields, schema)
})
